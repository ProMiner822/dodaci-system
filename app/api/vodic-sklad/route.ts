import {type NextRequest,NextResponse} from "next/server";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {changeOwnerStock,readOwnerStock,stockChange,StockError} from "@/lib/driver-owner-stock";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=45;
const origin="https://www.tropikavokado.sk";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
  "Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Vary":"Cookie",
}});
const error=(message:string,status:number)=>reply({error:message},status);
const deny=()=>error("Sklad je len pre správcu.",403);
async function auth(req:NextRequest){
  if(req.headers.get("sec-fetch-site")==="cross-site")return deny();
  const actor=await portalSession(req.cookies.get(portalCookie)?.value);
  return !actor?error("Prihlás sa do rozvozu.",401):actor.role!=="owner"?deny():null;
}
const fail=(e:unknown)=>e instanceof StockError?error(e.message,e.status):error("Stav skladu sa nepodarilo overiť. Pred ďalším zápisom ho obnov.",503);
export async function GET(req:NextRequest){
  try{
    const rejected=await auth(req);if(rejected)return rejected;
    const q=new URL(req.url).searchParams,date=q.get("date");
    if(q.size!==1||!date)return error("Vyber dnešný deň.",400);
    return reply(await readOwnerStock(date));
  }catch(e){return fail(e);}
}
async function smallJson(req:NextRequest){
  if(req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"||!req.body)return null;
  const reader=req.body.getReader(),decode=new TextDecoder();
  let chars="",bytes=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return JSON.parse(chars+decode.decode());
      if((bytes+=value.length)>2048){await reader.cancel();return null;}
      chars+=decode.decode(value,{stream:true});
    }
  }catch{return null;}
}
export async function POST(req:NextRequest){
  try{
    if(new URL(req.url).origin!==origin||req.headers.get("origin")!==origin)return deny();
    const rejected=await auth(req);if(rejected)return rejected;
    const parsed=stockChange.safeParse(await smallJson(req));
    if(!parsed.success)return error("Skontroluj počet kusov.",400);
    return reply(await changeOwnerStock(parsed.data));
  }catch(e){return fail(e);}
}
