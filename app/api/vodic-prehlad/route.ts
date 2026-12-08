import {type NextRequest,NextResponse} from "next/server";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {ownerDailySummary,ownerSummaryDate} from "@/lib/driver-owner-summary";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
  "Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff",
  "Vary":"Cookie",
}});
export async function GET(req:NextRequest){
  try{
    if(req.headers.get("sec-fetch-site")==="cross-site")return reply({error:"Prístup nie je povolený."},403);
    const actor=await portalSession(req.cookies.get(portalCookie)?.value);
    if(!actor)return reply({error:"Prihlás sa do rozvozu."},401);
    if(actor.role!=="owner")return reply({error:"Prehľad je len pre správcu."},403);
    const q=new URL(req.url).searchParams,date=q.get("date")??"";
    if(q.size!==1||!ownerSummaryDate(date))return reply({error:"Vyber deň z posledných 90 dní."},400);
    return reply(await ownerDailySummary(date));
  }catch{return reply({error:"Prehľad sa nepodarilo načítať. Skús ho obnoviť."},503);}
}
