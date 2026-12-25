import {type NextRequest,NextResponse} from "next/server";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {billingChange,BillingError,changeBilling,readBilling,correctionChange,changeCorrection} from "@/lib/driver-owner-billing";
import {ownerPendingHandovers} from "@/lib/driver-owner-pending";
import {ownerAuditSnapshot} from "@/lib/driver-owner-audit";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=45;
const origin="https://www.tropikavokado.sk";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
  "Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Vary":"Cookie",
}});
const error=(message:string,status:number)=>reply({error:message},status);
const deny=()=>error("Evidencia je len pre správcu.",403);
async function auth(req:NextRequest){
  if(req.headers.get("sec-fetch-site")==="cross-site")return deny();
  const actor=await portalSession(req.cookies.get(portalCookie)?.value);
  return !actor?error("Prihlás sa do rozvozu.",401):actor.role!=="owner"?deny():null;
}
function failure(e:unknown){
  return e instanceof BillingError?error(e.message,e.status):error("Evidenciu faktúr sa nepodarilo spracovať. Obnov zoznam a skontroluj stav.",503);
}
export async function GET(req:NextRequest){
  try{
    const rejected=await auth(req);if(rejected)return rejected;
    const q=new URL(req.url).searchParams;
    if(q.size===1&&q.get("pending")==="1")return reply(await ownerPendingHandovers());
    const audit=q.get("audit")==="1";
    if(audit){
      const date=q.get("date")??"";
      if(q.size!==2||q.getAll("date").length!==1)return error("Vyber jediný dátum kontroly.",400);
      const snapshot=await ownerAuditSnapshot(date);
      return new NextResponse(JSON.stringify(snapshot,null,2),{headers:{"Content-Type":"application/json; charset=utf-8","Content-Disposition":`attachment; filename="Tropik-kontrola-${date}.json"`,"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Vary":"Cookie"}});
    }
    const all=q.get("all")==="1";
    if(q.size!==(all?3:2)||q.getAll("from").length!==1||q.getAll("to").length!==1)
      return error("Vyber začiatok a koniec obdobia.",400);
    return reply(await readBilling(q.get("from")!,q.get("to")!,all));
  }catch(e){return failure(e);}
}
async function smallJson(req:NextRequest){
  if(req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"||!req.body)return null;
  const reader=req.body.getReader(),decode=new TextDecoder();
  let chars="",bytes=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return JSON.parse(chars+decode.decode());
      if((bytes+=value.length)>4096){await reader.cancel();return null;}
      chars+=decode.decode(value,{stream:true});
    }
  }catch{return null;}
}
export async function POST(req:NextRequest){
  try{
    if(new URL(req.url).origin!==origin||req.headers.get("origin")!==origin)return deny();
    const rejected=await auth(req);if(rejected)return rejected;
    const raw=await smallJson(req);
    if(raw&&typeof raw==="object"&&Object.hasOwn(raw,"disposition")){
      const correction=correctionChange.safeParse(raw);
      if(!correction.success)return error("Skontroluj doklad, dôvod a potvrdenie.",400);
      return reply(await changeCorrection(correction.data));
    }
    const parsed=billingChange.safeParse(raw);
    if(!parsed.success)return error("Skontroluj číslo faktúry a doklad.",400);
    return reply(await changeBilling(parsed.data));
  }catch(e){return failure(e);}
}
