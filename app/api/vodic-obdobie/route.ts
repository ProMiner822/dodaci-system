import {type NextRequest,NextResponse} from "next/server";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {ownerPeriodRanges,ownerPeriodReport} from "@/lib/driver-owner-period";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=45;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
  "Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Vary":"Cookie",
}});
export async function GET(req:NextRequest){
  try{
    const url=new URL(req.url),origin=req.headers.get("origin"),site=req.headers.get("sec-fetch-site");
    if((origin&&origin!==url.origin)||(site&&site!=="same-origin"&&site!=="none"))
      return reply({error:"Prístup nie je povolený."},403);
    const actor=await portalSession(req.cookies.get(portalCookie)?.value);
    if(!actor)return reply({error:"Prihlás sa do rozvozu."},401);
    if(actor.role!=="owner")return reply({error:"Prehľad je len pre správcu."},403);
    const q=url.searchParams,date=q.get("date")??"",kind=q.get("kind");
    if(q.size!==2||(kind!=="day"&&kind!=="week"&&kind!=="month"&&kind!=="rolling7"&&kind!=="rolling28"))
      return reply({error:"Vyber platné obdobie a dátum."},400);
    const ranges=ownerPeriodRanges(kind,date);
    if(!ranges)return reply({error:"Vyber platný deň z posledných 90 dní. Trend porovnáva iba ukončené dni."},400);
    return reply(await ownerPeriodReport(kind,date,ranges));
  }catch{return reply({error:"Prehľad sa nepodarilo načítať. Skús ho obnoviť."},503);}
}
