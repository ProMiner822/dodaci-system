import {type NextRequest,NextResponse} from "next/server";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {accountingCsv,monthlyExportRange} from "@/lib/driver-owner-export";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=45;
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Vary":"Cookie"};
const error=(message:string,status:number)=>NextResponse.json({error:message},{status,headers});
export async function GET(req:NextRequest){
  try{
    if(req.headers.get("sec-fetch-site")==="cross-site")return error("Export je len pre správcu.",403);
    const actor=await portalSession(req.cookies.get(portalCookie)?.value);
    if(!actor)return error("Prihlás sa do rozvozu.",401);
    if(actor.role!=="owner")return error("Export je len pre správcu.",403);
    const q=new URL(req.url).searchParams,month=q.get("month")??"";
    const range=q.size===1?monthlyExportRange(month):null;
    if(!range)return error("Vyber tento mesiac alebo jeden z troch predchádzajúcich.",400);
    return new Response(await accountingCsv(range),{headers:{...headers,"Content-Type":"text/csv; charset=utf-8",
      "Content-Disposition":'attachment; filename="Tropic-dodacie-listy-'+month+'.csv"'}});
  }catch{return error("Export sa nepodarilo pripraviť. Skús to znova.",503);}
}
