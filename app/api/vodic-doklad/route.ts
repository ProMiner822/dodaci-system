import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { orderGratisDefault } from "@/app/vodic/order-gratis-default";
import { calculateDeliveryPrices } from "@/lib/calculations";
import { driverToday } from "@/lib/driver-route";
import { portalCookie, portalSession } from "@/lib/driver-portal";
import { generateDeliveryPDF } from "@/lib/pdf";
import { LiveNoteError, liveDetails, liveDraft, liveSelection, liveStatus, sendLiveNote, signedLivePdf } from "@/lib/driver-live-note";
import { cubiconTestMail, sendPortalCubiconTest, testMailStatus } from "@/lib/driver-test-mail";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=40;
const secureHeaders={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:secureHeaders});
const error=(message:string,status:number)=>reply({ok:false,error:message},status);
const signatureField=z.string().max(330000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/);
const testSchema=z.object({
  action:z.enum(["preview","send"]),
  signature:signatureField,
  approval:z.boolean().optional(),
}).strict();
const liveFields={
  stop:liveSelection,
  delivered:z.number().int().min(1).max(100000),
  free:z.number().int().min(0).max(100000),
};
const liveReviewSchema=z.object({action:z.literal("draft"),...liveFields}).strict();
const liveSchema=z.object({
  ...liveFields,
  action:z.enum(["preview","send","confirm-send"]),
  signature:signatureField,
  approval:z.boolean().optional(),
  proof:z.string().regex(/^[0-9a-f]{64}$/).optional(),
}).strict();
const signedDate=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",day:"numeric",month:"numeric",year:"numeric"});
const session=(r:NextRequest)=>portalSession(r.cookies.get(portalCookie)?.value);
const liveFailure=(e:unknown)=>e instanceof LiveNoteError
  ?error(e.message,e.status):error("Dodací list sa teraz nedá spracovať. Najprv obnov stav, neposielaj naslepo.",503);
async function requestJson(r:Request) {
  if(!r.headers.get("content-type")?.toLowerCase().startsWith("application/json")||!r.body)return null;
  const reader=r.body.getReader(), chunks:string[]=[], codec=new TextDecoder();
  let length=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if((length+=value.length)>341000){await reader.cancel();return null}
      chunks.push(codec.decode(value,{stream:true}));
    }
    return JSON.parse(chunks.join("")+codec.decode());
  }catch{return null;}
}
function validPng(data:string){
  const b=Buffer.from(data.slice("data:image/png;base64,".length),"base64");
  if(b.length<33||b.subarray(0,8).toString("hex")!=="89504e470d0a1a0a"||b.subarray(12,16).toString("ascii")!=="IHDR")return false;
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20);
  return w>0&&h>0&&w<=1200&&h<=750&&w*h<=650000;
}
export async function GET(r:NextRequest){
  const q=new URL(r.url).searchParams;
  if(q.get("cubicon-writeoff-test")==="1"){
    try{
      if((await session(r))?.role!=="owner")return error("Skúška je len pre správcu.",403);
      const venue="EDOKIN Cubicon",ordered=30,orderWriteoff=10,priceWithVat=1.9;
      const freeQuantity=Number(orderGratisDefault({venue,ordered,orderWriteoff}).value);
      const quantity=ordered-freeQuantity;
      const pdf=await generateDeliveryPDF({
        deliveryNumber:"TEST-CUBICON-ODPIS",date:driverToday(),customerName:venue,
        customerEmail:"",address:"Staré Grunty 24, Bratislava",ico:"",icdph:"",
        quantity,freeQuantity,priceWithVat,signatureData:"",signatureDate:"",
        ...calculateDeliveryPrices(quantity,priceWithVat),
      });
      return new Response(Buffer.from(pdf),{headers:{...secureHeaders,"Content-Type":"application/pdf","Content-Disposition":'inline; filename="TEST-Cubicon-odpis.pdf"'}});
    }catch{return error("Skúšobný dodací list sa nepodarilo pripraviť.",503);}
  }
  if(q.has("date")||q.has("venue")){
    try{
      if(!await session(r))return error("Prihlás sa do rozvozu.",403);
      const stop=liveSelection.safeParse({date:q.get("date"),venue:q.get("venue")});
      if(!stop.success)return error("Vyber platnú zastávku.",400);
      if(q.get("document")==="1"){
        const stream=await signedLivePdf(stop.data);
        return new Response(stream,{headers:{...secureHeaders,"Content-Type":"application/pdf","Content-Disposition":'inline; filename="dodaci-list.pdf"'}});
      }
      return reply(await (q.get("status")==="1"?liveStatus(stop.data):liveDetails(stop.data)));
    }catch(e){return liveFailure(e);}
  }
  try{
    if((await session(r))?.role!=="owner")return error("Skúška je len pre správcu.",403);
    return reply({state:await testMailStatus(),draft:cubiconTestMail});
  }catch{return error("Stav testu sa teraz nedá načítať.",503);}
}
export async function POST(r:NextRequest){
  try{
    if(r.headers.get("origin")!==new URL(r.url).origin||r.headers.get("sec-fetch-site")==="cross-site")return error("Prístup nie je povolený.",403);
    const actor=await session(r);
    if(!actor)return error("Prihlás sa do rozvozu.",403);
    const raw=await requestJson(r);
    if(raw&&typeof raw==="object"&&Object.hasOwn(raw,"stop")){
      try{
        if("action" in raw&&raw.action==="draft"){
          const quote=liveReviewSchema.safeParse(raw);
          if(!quote.success)return error("Skontroluj počet kusov.",400);
          const b=quote.data,prepared=await liveDraft(b.stop,b.delivered,b.free,"");
          return prepared.state!=="ready"?reply({state:prepared.state}):
            reply({state:"ready",draft:prepared.draft,proof:prepared.reviewProof,ordered:prepared.ordered});
        }
        const checked=liveSchema.safeParse(raw);
        if(!checked.success||!validPng(checked.data.signature))return error("Skontroluj počet kusov a podpis.",400);
        const b=checked.data;
        if(b.action!=="preview"&&(new URL(r.url).origin!=="https://www.tropikavokado.sk"||!b.approval||!b.proof))return error("Najprv skontroluj a potvrď odoslanie dodacieho listu.",403);
        const prepared=await liveDraft(b.stop,b.delivered,b.free,b.signature);
        if(prepared.state!=="ready")return reply({state:prepared.state});
        if(b.action==="preview"){
          const pdf=await generateDeliveryPDF(prepared.data);
          return reply({state:"ready",draft:prepared.draft,proof:prepared.approval,ordered:prepared.ordered,pdf:Buffer.from(pdf).toString("base64")});
        }
        const approved=b.action==="confirm-send"?prepared.reviewProof:prepared.approval;
        if(b.proof!==approved)return error("Údaje alebo adresát sa zmenili. Skontroluj nový náhľad pred odoslaním.",409);
        return reply({state:await sendLiveNote(b.stop,prepared)});
      }catch(e){return liveFailure(e);}
    }
    if(actor.role!=="owner")return error("Skúška je len pre správcu.",403);
    const parsed=testSchema.safeParse(raw);
    if(!parsed.success||!validPng(parsed.data.signature))return error("Doplň platný skúšobný podpis.",400);
    if(parsed.data.action==="send"&&new URL(r.url).origin!=="https://www.tropikavokado.sk")return error("Odoslanie je dostupné len na hlavnej stránke Tropicu.",403);
    if(parsed.data.action==="send"&&parsed.data.approval!==true)return error("Potvrď odoslanie skúšobného e-mailu.",400);
    if(parsed.data.action==="send"){
      const state=await testMailStatus();
      if(state!=="ready")return reply({state});
    }
    const priceWithVat=1.9,quantity=30,date=driverToday();
    const pdf=await generateDeliveryPDF({
      deliveryNumber:"TEST-ROZVOZ-CUBICON-30",date,customerName:"EDOKIN Cubicon",
      customerEmail:cubiconTestMail.to,address:"Staré Grunty 24, Bratislava",ico:"",icdph:"",
      quantity,freeQuantity:0,priceWithVat,signatureData:parsed.data.signature,signatureDate:signedDate.format(new Date()),
      ...calculateDeliveryPrices(quantity,priceWithVat),
    });
    if(parsed.data.action==="preview"){
      return new Response(Buffer.from(pdf),{headers:{...secureHeaders,"Content-Type":"application/pdf","Content-Disposition":'inline; filename="'+cubiconTestMail.filename+'"'}});
    }
    return reply({state:await sendPortalCubiconTest(pdf)});
  }catch{return error("Test sa teraz nepodarilo spracovať. Najprv obnov stav, neposielaj naslepo.",503);}
}
