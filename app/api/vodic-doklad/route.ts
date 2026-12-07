import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { calculateDeliveryPrices } from "@/lib/calculations";
import { driverToday } from "@/lib/driver-route";
import { portalCookie, portalSession } from "@/lib/driver-portal";
import { generateDeliveryPDF } from "@/lib/pdf";
import { cubiconTestMail, sendPortalCubiconTest, testMailStatus } from "@/lib/driver-test-mail";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=40;
const secureHeaders={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:secureHeaders});
const error=(message:string,status:number)=>reply({ok:false,error:message},status);
const bodySchema=z.object({
  action:z.enum(["preview","send"]),
  signature:z.string().max(330000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/),
  approval:z.boolean().optional(),
}).strict();
const signedDate=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",day:"numeric",month:"numeric",year:"numeric"});
const owner=async(r:NextRequest)=>(await portalSession(r.cookies.get(portalCookie)?.value))?.role==="owner";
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
  try{
    if(!await owner(r))return error("Skúška je len pre správcu.",403);
    return reply({state:await testMailStatus(),draft:cubiconTestMail});
  }catch{return error("Stav testu sa teraz nedá načítať.",503);}
}
export async function POST(r:NextRequest){
  try{
    if(r.headers.get("origin")!==new URL(r.url).origin||r.headers.get("sec-fetch-site")==="cross-site"||!await owner(r))return error("Skúška je len pre správcu.",403);
    const parsed=bodySchema.safeParse(await requestJson(r));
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
