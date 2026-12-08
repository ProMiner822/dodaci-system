import {createHash,randomUUID} from "node:crypto";
import {BlobPreconditionFailedError,get,put} from "@vercel/blob";
import {z} from "zod";
import {driverToday} from "./driver-route";
import {readOwnerLedger} from "./driver-owner-ledger";

const date=z.string().regex(/^20\d\d-\d\d-\d\d$/);
const valid=(s:string)=>date.safeParse(s).success&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const shift=(s:string,n:number)=>new Date(Date.parse(s+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
export function validBillingRange(from:string,to:string,today=driverToday()){
  return valid(from)&&valid(to)&&valid(today)&&from<=to&&to<=today&&from>=shift(today,-89);
}
const invoiceNumber=z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}][\p{L}\p{N} ._/#–-]*$/u);
const entry=z.object({invoice:invoiceNumber.nullable(),revision:z.uuid(),changedAt:z.number().int().positive()}).strict();
const stored=z.record(z.string().regex(/^[a-f0-9]{64}$/),entry);
export const billingChange=z.object({
  date,id:z.string().min(1).max(256).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)),
  invoice:invoiceNumber.nullable(),revision:z.uuid().nullable(),
}).strict();
type Change=z.infer<typeof billingChange>;
const key=(month:string)=>"dodaci-system/owner-billing-v1/"+month+".json";
const entryKey=(id:string,date:string)=>createHash("sha256").update(JSON.stringify([id,date])).digest("hex");
async function readMonth(month:string){
  const blob=await get(key(month),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!blob)return {rows:{} as z.infer<typeof stored>,etag:null};
  if(blob.statusCode!==200||!blob.stream||blob.blob.size>800000)throw Error("Billing record unavailable");
  return {rows:stored.parse(await new Response(blob.stream).json()),etag:blob.blob.etag};
}
export class BillingError extends Error {
  constructor(message:string,public status:number){super(message);}
}
export async function readBilling(from:string,to:string){
  if(!validBillingRange(from,to))throw new BillingError("Vyber obdobie v rámci posledných 90 dní.",400);
  return readBillingDocs(from,to);
}
// Both readers use the same confirmed ledger and the same invoice links.
// Each caller owns access checks and validates the requested period.
export async function readBillingDocs(from:string,to:string,includeNoCharge=false){
  const ledger=await readOwnerLedger(from,to);
  const charged=ledger.docs.filter(x=>x.grossCents>0);
  const selected=includeNoCharge?ledger.docs:charged;
  const snapshots=new Map(await Promise.all(
    [...new Set(charged.map(x=>x.date.slice(0,7)))].map(async month=>[month,(await readMonth(month)).rows] as const)
  ));
  const docs=selected.map(doc=>{
    const row=snapshots.get(doc.date.slice(0,7))?.[entryKey(doc.id,doc.date)];
    return {...doc,invoice:row?.invoice??null,revision:row?.revision??null};
  }).sort((a,b)=>a.venue.localeCompare(b.venue,"sk")||b.date.localeCompare(a.date)||a.number.localeCompare(b.number,"sk"));
  return {from,to,docs,noCharge:ledger.docs.length-charged.length,unresolved:ledger.unresolved.length,historyBounded:ledger.historyBounded};
}
export async function changeBilling(raw:Change){
  const parsed=billingChange.safeParse(raw);
  if(!parsed.success)throw new BillingError("Skontroluj číslo faktúry a doklad.",400);
  const {date,id,invoice,revision}=parsed.data;
  if(!validBillingRange(date,date))throw new BillingError("Doklad musí byť z posledných 90 dní.",400);
  const {docs}=await readOwnerLedger(date,date);
  const doc=docs.find(d=>d.id===id&&d.date===date&&d.grossCents>0);
  if(!doc||docs.filter(d=>d.id===id&&d.date===date).length!==1)
    throw new BillingError("Potvrdený doklad sa nenašiel. Obnov zoznam.",404);
  const month=date.slice(0,7),idHash=entryKey(id,date);
  const conflict="Priradenie sa medzitým zmenilo. Obnov zoznam a skús znova.";
  for(let tries=0;tries<4;tries++){
    const current=await readMonth(month),old=current.rows[idHash];
    if((old?.invoice??null)===invoice)return {invoice,revision:old?.revision??null};
    if((old?.revision??null)!==revision)throw new BillingError(conflict,409);
    const updated={invoice,revision:randomUUID(),changedAt:Date.now()};
    const body=JSON.stringify({...current.rows,[idHash]:updated});
    if(Buffer.byteLength(body)>800000)throw new BillingError("Evidencia tohto mesiaca je plná. Priradenie sa nezmenilo.",409);
    try{
      await put(key(month),body,{access:"private",allowOverwrite:!!current.etag,addRandomSuffix:false,
        ...(current.etag?{ifMatch:current.etag}:{}),contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
      return {invoice,revision:updated.revision};
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw new BillingError(conflict,409);
}
