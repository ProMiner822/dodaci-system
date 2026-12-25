import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { verifyToken, SESSION_COOKIE } from "@/lib/auth";
import { acceptablePassword, activate, changeDriverPassword, createEnrollment, driverLogin,
  enrollmentStates, initializeDispatchConnector, isDriverUser, portalCookie, portalMaxAge, portalSession, portalToken } from "@/lib/driver-portal";

import { addonChoices, addonFields, appendAddon, routeWithAddons } from "@/lib/driver-addons";
import {sendOwnerAuditAfterClose,readOwnerAuditState} from "@/lib/driver-audit-mail";
import {handoverFields,recordHandover} from "@/lib/driver-handover";
import { finishFields, finishRoute, inspectFinish } from "@/lib/driver-finish";
import {readRideStart,startDate,startRide} from "@/lib/driver-start";
import { DriverRouteError } from "@/lib/driver-route-records";
import { driverDate, driverToday, fetchDriverRoute } from "@/lib/driver-route";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
  "Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"
}});
const error=(message:string,status:number)=>reply({ok:false,error:message},status);
const deny=()=>error("Prístup nie je povolený.",403);
const invalid=()=>error("Údaje nesedia alebo platnosť odkazu vypršala.",401);
const busy=()=>error("Rozvoz sa teraz nedá načítať. Skús to o chvíľu.",503);
const legacyOwner=async(r:NextRequest)=>{
  const token=r.cookies.get(SESSION_COOKIE)?.value;
  return !!token&&!!(await verifyToken(token));
};
const loginName=z.string().trim().toLowerCase().max(30);
const password=z.string().min(1).max(128);
const forms=z.discriminatedUnion("action",[
  z.object({action:z.literal("enroll"),name:loginName,role:z.enum(["owner","driver"])}).strict(),
  z.object({action:z.literal("activate"),name:loginName,token:z.string().length(43),password}).strict(),
  z.object({action:z.literal("login"),name:loginName,password}).strict(),
  z.object({action:z.literal("change"),current:password,password}).strict(),
  z.object({action:z.literal("connect")}).strict(),
  z.object({action:z.literal("add-on"),...addonFields}).strict(),
  z.object({action:z.literal("handover"),...handoverFields}).strict(),
  z.object({action:z.literal("finish"),...finishFields}).strict(),
  z.object({action:z.literal("start"),date:startDate}).strict(),
  z.object({action:z.literal("logout")}).strict()
]);
const noCacheSecure={httpOnly:true,secure:true,sameSite:"strict" as const,path:"/",maxAge:portalMaxAge};
async function setSession(name:Parameters<typeof portalToken>[0],version:string){
  const res=reply({ok:true});
  res.cookies.set(portalCookie,await portalToken(name,version),noCacheSecure);
  return res;
}
async function limitedJson(r:Request) {
  if(!r.headers.get("content-type")?.toLowerCase().startsWith("application/json")||!r.body)return null;
  const reader=r.body.getReader(), chunks:string[]=[], codec=new TextDecoder();
  let length=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if((length+=value.length)>15000){await reader.cancel();return null}
      chunks.push(codec.decode(value,{stream:true}));
    }
    return JSON.parse(chunks.join("")+codec.decode());
  }catch{return null}
}
export async function GET(r:NextRequest) {
  try{
    const url=new URL(r.url),mode=url.searchParams.get("mode");
    if(mode==="setup")return await legacyOwner(r)?reply({accounts:await enrollmentStates()}):deny();
    if(mode==="connection"){
      if(!await legacyOwner(r))return deny();
      const date=url.searchParams.get("date")??driverToday();
      if(!driverDate(date))return error("Vyber platný deň.",400);
      const plan=await fetchDriverRoute(date);
      return reply({date,closed:plan.closed,stops:plan.stops.length,pieces:plan.stops.reduce((n,s)=>n+s.qty,0)});
    }
    const session=await portalSession(r.cookies.get(portalCookie)?.value);
    if(!session)return error("Prihlás sa do rozvozu.",401);
    if(mode==="session")return reply({name:session.name,role:session.role});
    const date=url.searchParams.get("date")||"";
    if(!driverDate(date))return error("Vyber platný deň.",400);
    if(mode==="add-ons")return reply({venues:await addonChoices(date,session.role==="owner")});
    if(mode==="finish")return reply(await inspectFinish(date));
    if(mode==="audit-status"){
      const revision=url.searchParams.get("revision")??"";
      if(date!==driverToday()||!/^[a-f0-9]{64}$/.test(revision))return error("Vyber platnú kontrolu.",400);
      return reply({state:await readOwnerAuditState(date,revision)});
    }
    if(mode!=="route")return error("Vyber platný deň.",400);
    const [route,rideStartedAt]=await Promise.all([
      fetchDriverRoute(date).then(routeWithAddons),
      readRideStart(date).catch(()=>undefined),
    ]);
    return reply({...route,rideStartedAt});
  }catch(e){return e instanceof DriverRouteError?error(e.message,e.status):busy();}
}
export async function POST(r:NextRequest) {
  try{
    if(r.headers.get("origin")!==new URL(r.url).origin||r.headers.get("sec-fetch-site")==="cross-site")return deny();
    const parsed=forms.safeParse(await limitedJson(r));
    if(!parsed.success)return error("Skontroluj zadané údaje.",400);
    const b=parsed.data;
    if(b.action==="logout"){
      const res=reply({ok:true});res.cookies.set(portalCookie,"",{...noCacheSecure,maxAge:0});return res;
    }
    if(b.action==="connect"){
      if(!await legacyOwner(r))return deny();
      return reply(await initializeDispatchConnector());
    }
    if(b.action==="enroll"){
      if(!await legacyOwner(r)||!isDriverUser(b.name))return deny();
      const saved=await createEnrollment(b.name,b.role);
      if(saved.state!=="ready")return error(saved.state==="active"?"Účet je už aktivovaný.":"Odkaz sa medzitým zmenil.",409);
      return reply({name:b.name,token:saved.token,expires:saved.expires});
    }
    if(b.action==="activate"||b.action==="login"){
      if(!isDriverUser(b.name))return invalid();
      if(b.action==="activate"&&!acceptablePassword(b.password,b.name))return error("Vyber heslo s aspoň 14 znakmi bez prihlasovacieho mena.",400);
      const result=b.action==="activate"?await activate(b.name,b.token,b.password):await driverLogin(b.name,b.password);
      if(result.state==="ok")return await setSession(b.name,result.version);
      return result.state==="locked"?error("Priveľa pokusov. Skús znovu o 15 minút.",429):invalid();
    }
    const session=await portalSession(r.cookies.get(portalCookie)?.value);
    if(!session)return deny();
    if(b.action==="add-on"){
      if(new URL(r.url).origin!=="https://www.tropikavokado.sk")return deny();
      return reply(await appendAddon({date:b.date,venue:b.venue,qty:b.qty,free:b.free,requestId:b.requestId},session.name,session.role==="owner"));
    }
    if(b.action==="handover"){
      if(new URL(r.url).origin!=="https://www.tropikavokado.sk")return deny();
      const {action:_,...fields}=b;
      return reply(await recordHandover(fields,session.name));
    }
    if(b.action==="start"){
      if(new URL(r.url).origin!=="https://www.tropikavokado.sk")return deny();
      return reply(await startRide(b.date,session.name));
    }
    if(b.action==="finish"){
      if(new URL(r.url).origin!=="https://www.tropikavokado.sk")return deny();
      const closed=await finishRoute({date:b.date,revision:b.revision,undelivered:b.undelivered},session.name);
      // Audit mail is independent of route closure and never retries a customer document.
      after(async()=>{try{await sendOwnerAuditAfterClose(b.date,b.revision);}catch{ /* Owner audit is not a delivery action. */ }});
      return reply(closed);
    }
    if(b.action==="change"){
      if(!acceptablePassword(b.password,session.name)||b.current===b.password)return error("Vyber odlišné heslo s aspoň 14 znakmi bez prihlasovacieho mena.",400);
      const result=await changeDriverPassword(session.name,b.current,b.password,session.version);
      return result.state==="ok"?await setSession(session.name,result.version):invalid();
    }
    return deny();
  }catch(e){return e instanceof DriverRouteError?error(e.message,e.status):busy();}
}
