import {get,put} from "@vercel/blob";
import nodemailer from "nodemailer";
import {z} from "zod";
import {supplier} from "./constants";
import {inspectFinish} from "./driver-finish";
import {ownerAuditSnapshot} from "./driver-owner-audit";

const day=z.string().regex(/^20\d\d-\d\d-\d\d$/).refine(v=>Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
const revisionField=z.string().regex(/^[a-f0-9]{64}$/);
const instant=z.number().int().positive();
const count=z.number().int().min(0).max(10000000);
const venue=z.string().trim().min(1).max(180).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const number=z.string().trim().min(1).max(64).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const docSchema=z.object({
  number,date:day,venue,paid:count,free:count,grossCents:z.number().int().min(0).max(10_000_000_000),
  disposition:z.enum(["active","test","error"]),
}).strict().refine(v=>v.paid+v.free<=100000);
const unsignedSchema=z.object({venue,delivered:z.number().int().min(1).max(100000),free:count,at:instant})
  .strict().refine(v=>v.free<=v.delivered);
const snapshotSchema=z.object({
  version:z.literal(1),date:day,asOf:instant,unresolved:count,historyBounded:z.boolean(),
  docs:z.array(docSchema).max(2000),unsigned:z.array(unsignedSchema).max(200),open:count,followUp:count,
}).strict();
const payloadSchema=snapshotSchema.extend({
  revision:revisionField,completedAt:instant,undelivered:z.array(venue).max(200),
}).refine(v=>v.asOf>=v.completedAt&&v.docs.every(d=>d.date===v.date));
const claimSchema=z.object({
  state:z.enum(["sending","sent","review"]),created:instant,messageId:z.string().min(1).max(1000).optional(),
  payload:payloadSchema,
}).strict().refine(v=>v.state!=="sent"||!!v.messageId);
type Claim=z.infer<typeof claimSchema>;
type Payload=z.infer<typeof payloadSchema>;
export type OwnerAuditMailState="ready"|"sending"|"sent"|"review"|"unavailable";
const stale=4*60*1000;
const maxBytes=500_000;
const path=(date:string,revision:string)=>"dodaci-system/owner-audit-mail-v1/"+date+"/"+revision+".json";
const valid=(date:string,revision:string)=>day.safeParse(date).success&&revisionField.safeParse(revision).success;
const actual=(claim:Claim|null):OwnerAuditMailState=>!claim?"ready":
  claim.state==="sending"&&Date.now()-claim.created>stale?"review":claim.state;
async function read(date:string,revision:string){
  const res=await get(path(date,revision),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!res)return null;
  if(res.statusCode!==200||!res.stream||res.blob.size>maxBytes)throw Error("Audit state unavailable");
  const raw=await new Response(res.stream).arrayBuffer();
  if(raw.byteLength>maxBytes)throw Error("Audit state unavailable");
  const value=claimSchema.parse(JSON.parse(new TextDecoder().decode(raw)));
  if(value.payload.date!==date||value.payload.revision!==revision)throw Error("Audit state unavailable");
  return {value,etag:res.blob.etag};
}
async function record(date:string,revision:string,value:Claim,etag?:string){
  const body=JSON.stringify(value);
  if(Buffer.byteLength(body)>maxBytes)throw Error("Audit snapshot exceeds limit");
  return put(path(date,revision),body,{access:"private",allowOverwrite:!!etag,addRandomSuffix:false,
    ...(etag?{ifMatch:etag}:{}),contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
}
export async function ownerAuditMailStatus(date:string,revision:string):Promise<OwnerAuditMailState>{
  if(!valid(date,revision))return "unavailable";
  try{return actual((await read(date,revision))?.value??null);}
  catch{return "review";}
}

export async function readOwnerAuditState(date:string,revision:string):Promise<"ready"|"sending"|"sent"|"review">{
  const state=await ownerAuditMailStatus(date,revision);
  return state==="unavailable"?"review":state;
}

type Inspection=Awaited<ReturnType<typeof inspectFinish>>;
function confirmedClose(check:Inspection,revision:string){
  if(check.changed||check.revision!==revision||!check.completed||!check.rows.length||
    check.rows.some(r=>r.state==="sending"||r.state==="review"))return null;
  const missing=new Set(check.rows.filter(r=>r.state==="missing").map(r=>r.venue));
  const supplied=new Set(check.completed.undelivered);
  if(supplied.size!==check.completed.undelivered.length||missing.size!==supplied.size||[...supplied].some(v=>!missing.has(v)))return null;
  return check.completed;
}
const sameList=(a:string[],b:string[])=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
function makePayload(snapshot:unknown,check:Inspection,date:string,revision:string):Payload|null{
  const result=snapshotSchema.safeParse(snapshot),close=confirmedClose(check,revision);
  if(!result.success||!close||result.data.date!==date)return null;
  // Actual handover confirmations, never planned counts. Independent reads
  // must agree on every unsigned stop in this close.
  const unsigned=result.data.unsigned;
  const expected=check.rows.filter(r=>r.state==="handover");
  const matches=expected.every(r=>!!r.handover&&unsigned.filter(x=>
    x.venue===r.venue&&x.delivered===r.handover?.delivered&&x.free===r.handover?.free&&x.at===r.handover?.at).length===1);
  if(!matches||expected.length!==unsigned.length)return null;
  // The financial ledger already identifies uncertain documents. Missing
  // actual quantities in closure inspection are an additional completeness
  // warning, not a basis for asserting that a PDF was sent.
  const closeUncertain=check.rows.filter(r=>r.state==="sent"&&!check.quantities.find(q=>q.venue===r.venue)?.actual).length;
  const payload=payloadSchema.safeParse({...result.data,unresolved:Math.max(result.data.unresolved,closeUncertain),
    revision,completedAt:close.completedAt,undelivered:[...close.undelivered]});
  return payload.success?payload.data:null;
}
export async function sendOwnerAuditAfterClose(date:string,revision:string):Promise<OwnerAuditMailState>{
  if(!valid(date,revision))return "unavailable";
  try{
    const existing=await read(date,revision);
    if(existing)return actual(existing.value);
  }catch{return "review";}
  const owner=supplier.email.trim().toLowerCase();
  const user=process.env.GMAIL_USER?.trim().toLowerCase(),pass=process.env.GMAIL_APP_PASSWORD;
  if(!owner||user!==owner||!pass)return "unavailable";
  let payload:Payload|null;
  try{
    const before=await inspectFinish(date),close=confirmedClose(before,revision);
    if(!close)return "unavailable";
    const snapshot=await ownerAuditSnapshot(date);
    const after=await inspectFinish(date),latest=confirmedClose(after,revision);
    if(!latest||latest.completedAt!==close.completedAt||!sameList(latest.undelivered,close.undelivered))return "unavailable";
    payload=makePayload(snapshot,after,date,revision);
    if(!payload)return "unavailable";
  }catch{return "unavailable";}
  const claim:Claim={state:"sending",created:Date.now(),payload};
  if(Buffer.byteLength(JSON.stringify(claim))>maxBytes-2000)return "unavailable";
  let etag:string;
  try{
    const saved=await record(date,revision,claim);
    if(!saved.etag)return "review"; // Uncertain claim: never contact SMTP.
    etag=saved.etag;
  }catch{
    // A competing/ambiguous first write can have succeeded. An existing
    // sending or review claim always blocks subsequent SMTP, even when stale.
    return ownerAuditMailStatus(date,revision).then(s=>s==="ready"?"review":s);
  }
  try{
    const transporter=nodemailer.createTransport({
      host:"smtp.gmail.com",port:465,secure:true,auth:{user,pass},
      connectionTimeout:6500,greetingTimeout:6500,socketTimeout:12000,
    });
    try{
      const subject="Tropic audit snapshot | "+date+" | "+revision;
      const valid=payload.docs.filter(d=>d.disposition==="active");
      const lines=[
        "Tropik – prehľad dodacích listov z "+date.split("-").reverse().join(".") ,
        "Podľa potvrdených dokladov: "+valid.length+" DL · "+valid.reduce((n,d)=>n+d.paid+d.free,0)+" ks.",
        "",
        "DORUČENÉ BEZ PODPÍSANÉHO DL – TREBA VYBAVIŤ ("+payload.unsigned.length+")",
        ...(payload.unsigned.length?payload.unsigned.map(d=>"• "+d.venue+" – "+d.delivered+" ks"+(d.free?" (z toho "+d.free+" grátis)":"")):["Žiadne evidované dodávky bez podpísaného DL."]),
        "",
        "NEDORUČENÉ PODĽA UZAVRETIA JAZDY ("+payload.undelivered.length+")",
        ...(payload.undelivered.length?payload.undelivered.map(v=>"• "+v):["Žiadne."]),
        ...(payload.unresolved||payload.historyBounded?["","Upozornenie: evidencia obsahuje položky na overenie."]:[]),
        "",
        "Tento interný prehľad je určený iba majiteľovi. Zákazníkom sa neposiela. Nie je to faktúra.",
        "",
        "Technický podklad automatickej kontroly:",
        "BEGIN_TROPIC_AUDIT_SNAPSHOT_V1",JSON.stringify(payload),"END_TROPIC_AUDIT_SNAPSHOT_V1",
      ];
      const body=lines.join("\n");
      const result=await transporter.sendMail({from:{name:"Tropic Avokáda",address:owner},to:owner,subject,text:body});
      if(typeof result.messageId!=="string"||!result.messageId||result.messageId.length>1000||
        !Array.isArray(result.accepted)||result.accepted.length!==1||String(result.accepted[0]).toLowerCase()!==owner||
        (Array.isArray(result.rejected)&&result.rejected.length))throw Error("Unconfirmed audit mail");
      try{await record(date,revision,{...claim,state:"sent",messageId:result.messageId},etag);}
      catch{return "review";}
      return "sent";
    }finally{try{transporter.close();}catch{/* No further SMTP action. */}}
  }catch{
    try{await record(date,revision,{...claim,state:"review"},etag);}catch{/* Original claim remains; never resend. */}
    return "review";
  }
}
