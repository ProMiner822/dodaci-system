import { BlobPreconditionFailedError, put } from "@vercel/blob";
import nodemailer from "nodemailer";
import { z } from "zod";
import { readPortalJson } from "./driver-portal";

export const cubiconTestMail={
  to:"zachar@edo-kin.sk",
  from:"zachar.ado@gmail.com",
  subject:"TEST – Dodací list Tropic | EDOKIN Cubicon",
  text:"Ahoj, v prílohe posielam skúšobný dodací list z Rozvozu na 30 ks avokáda. Je to len test, nie potvrdenie dodania.",
  filename:"Tropic-Cubicon-TEST-30.pdf",
} as const;

const path="dodaci-system/driver-portal-v1/cubicon-mail-demo-30-v1.json";
const statusSchema=z.object({
  state:z.enum(["sending","sent","review"]),
  created:z.number(),
  messageId:z.string().optional()
});
type PilotState=z.infer<typeof statusSchema>;
const stale=4*60*1000;
const read=async()=>{
  const existing=await readPortalJson<unknown>(path);
  return existing?{...existing,value:statusSchema.parse(existing.value)}:null;
};
function actual(state:PilotState|null){
  if(!state)return "ready" as const;
  if(state.state==="sending"&&Date.now()-state.created>stale)return "review" as const;
  return state.state;
}
export async function testMailStatus(){
  return actual((await read())?.value??null);
}
async function record(state:PilotState,etag?:string){
  const r=await put(path,JSON.stringify(state),{
    access:"private",allowOverwrite:!!etag,addRandomSuffix:false,...(etag?{ifMatch:etag}:{}),
    contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
  });
  return r.etag;
}
export async function sendPortalCubiconTest(attachment:Uint8Array){
  const existing=await read();
  if(existing)return actual(existing.value);
  const user=process.env.GMAIL_USER?.trim().toLowerCase();
  const pass=process.env.GMAIL_APP_PASSWORD;
  if(user!==cubiconTestMail.from||!pass)throw Error("Pilot mail is not configured");
  const created=Date.now();
  let etag:string;
  try{
    etag=await record({state:"sending",created});
  }catch(e){
    // A competing request can win the single create. Never invoke SMTP if the
    // record cannot be claimed, even when the outcome of the write is unclear.
    const current=await read();
    if(current)return actual(current.value);
    if(e instanceof BlobPreconditionFailedError)return "sending" as const;
    throw e;
  }
  const transporter=nodemailer.createTransport({
    host:"smtp.gmail.com",port:465,secure:true,auth:{user,pass},
    connectionTimeout:6500,greetingTimeout:6500,socketTimeout:12000,
  });
  try{
    const result=await transporter.sendMail({
      from:{name:"Tropic Avokáda",address:cubiconTestMail.from},
      to:cubiconTestMail.to,subject:cubiconTestMail.subject,text:cubiconTestMail.text,
      attachments:[{filename:cubiconTestMail.filename,content:Buffer.from(attachment),contentType:"application/pdf"}],
    });
    if(!result.messageId||!Array.isArray(result.accepted)||result.accepted.length!==1||
      String(result.accepted[0]).toLowerCase()!==cubiconTestMail.to)throw Error("Unconfirmed mail delivery");
    try{await record({state:"sent",created,messageId:result.messageId},etag);}
    catch{ return "review" as const; }
    return "sent" as const;
  }catch{
    try{await record({state:"review",created},etag);}catch{ /* The original sending claim still blocks retries. */ }
    return "review" as const;
  }finally{transporter.close();}
}
