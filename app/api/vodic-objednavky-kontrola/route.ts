import {type NextRequest,NextResponse} from "next/server";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {missingChange,missingSettings,ownerMissingToday,updateMissingSettings} from "@/lib/driver-owner-missing";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=45;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
  "Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Vary":"Cookie",
}});
const denied=()=>reply({error:"Prístup nie je povolený."},403);
async function authenticate(req:NextRequest,write=false){
  const url=new URL(req.url),origin=req.headers.get("origin"),site=req.headers.get("sec-fetch-site");
  if((write&&(url.origin!=="https://www.tropikavokado.sk"||origin!==url.origin))||
    (origin&&origin!==url.origin)||(site&&site!=="same-origin"&&site!=="none"))return denied();
  const actor=await portalSession(req.cookies.get(portalCookie)?.value);
  if(!actor)return reply({error:"Prihlás sa do rozvozu."},401);
  if(actor.role!=="owner")return denied();
  return null;
}
export async function GET(req:NextRequest){
  try{
    const problem=await authenticate(req);
    if(problem)return problem;
    const q=new URL(req.url).searchParams;
    if(!q.size)return reply(await ownerMissingToday());
    if(q.size===1&&q.get("mode")==="settings")return reply(await missingSettings());
    return reply({error:"Neplatná požiadavka."},400);
  }catch{return reply({error:"Objednávky sa nepodarilo bezpečne overiť. Skús obnoviť kontrolu."},503);}
}
export async function POST(req:NextRequest){
  try{
    const problem=await authenticate(req,true);
    if(problem)return problem;
    if(new URL(req.url).search||!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")||!req.body)
      return reply({error:"Neplatná požiadavka."},400);
    const reader=req.body.getReader(), chunks:string[]=[], codec=new TextDecoder();
    let size=0;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;
      if(size>2048){await reader.cancel();return reply({error:"Neplatná požiadavka."},400);}
      chunks.push(codec.decode(value,{stream:true}));
    }
    let body:unknown;
    try{body=JSON.parse(chunks.join("")+codec.decode());}catch{return reply({error:"Neplatná požiadavka."},400);}
    const checked=missingChange.safeParse(body);
    if(!checked.success)return reply({error:"Skontroluj prevádzku a vybrané dni."},400);
    const saved=await updateMissingSettings(checked.data);
    if(saved==="conflict")return reply({error:"Nastavenia sa zmenili. Obnov ich a skús znova."},409);
    if(saved==="venue")return reply({error:"Prevádzka nie je v zozname."},404);
    if(saved==="limit")return reply({error:"Zoznam nastavení je plný."},409);
    return reply({ok:true});
  }catch{return reply({error:"Nastavenie sa nepodarilo uložiť."},503);}
}
