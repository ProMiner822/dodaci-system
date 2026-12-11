import {NextRequest,NextResponse} from "next/server";
import {z} from "zod";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {activeReminderEndpoint,pushSubscription,reminderConfig,saveReminderSubscription,sendDriverTestReminder} from "@/lib/driver-reminders";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const session=(r:NextRequest)=>portalSession(r.cookies.get(portalCookie)?.value);
const changes=z.discriminatedUnion("action",[
  z.object({action:z.literal("subscribe"),subscription:pushSubscription}).strict(),
  z.object({action:z.literal("test"),endpoint:z.string().max(2000)}).strict(),
  z.object({action:z.literal("disable"),endpoint:z.string().max(2000)}).strict(),
]);
export async function GET(r:NextRequest){
  try{
    const user=await session(r);
    if(!user)return reply({error:"Prihlás sa do Rozvozu."},401);
    const config=reminderConfig();
    if(!config)return reply({available:false});
    // The active endpoint stays private; the browser can compare its hash.
    const endpoint=await activeReminderEndpoint(user.name,user.version);
    const fingerprint=endpoint?Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(endpoint))).toString("hex"):null;
    return reply({available:true,publicKey:config.publicKey,fingerprint});
  }catch{return reply({error:"Stav upozornení sa nepodarilo overiť."},503);}
}
export async function POST(r:NextRequest){
  if(r.headers.get("origin")!==r.nextUrl.origin||r.headers.get("sec-fetch-site")==="cross-site")
    return reply({error:"Prístup nie je povolený."},403);
  const user=await session(r);
  if(!user)return reply({error:"Prihlás sa do Rozvozu."},401);
  try{
    if(!r.headers.get("content-type")?.startsWith("application/json")||!r.body)return reply({error:"Neplatná požiadavka."},400);
    const reader=r.body.getReader(),decoder=new TextDecoder();
    let raw="",size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>4096){await reader.cancel();return reply({error:"Neplatná požiadavka."},400);}
      raw+=decoder.decode(value,{stream:true});
    }
    let json:unknown;
    try{json=JSON.parse(raw+decoder.decode());}catch{return reply({error:"Neplatná požiadavka."},400);}
    const parsed=changes.safeParse(json);
    if(!parsed.success)return reply({error:"Toto zariadenie neposkytlo podporované upozornenia."},400);
    const b=parsed.data;
    if(b.action==="test"){
      const config=reminderConfig();
      if(!config)return reply({error:"Upozornenia ešte nie sú pripravené."},503);
      const result=await sendDriverTestReminder(config,user.name,user.version,b.endpoint);
      if(result==="accepted")return reply({ok:true});
      if(result==="already-tested")return reply({error:"Jedna skúšobná správa sa už dnes spustila."},429);
      return reply({error:"Na tomto telefóne najprv zapni upozornenia. Ak už sú zapnuté, vypni ich a znova zapni."},409);
    }
    if(b.action==="subscribe"&&!reminderConfig())return reply({error:"Upozornenia ešte nie sú pripravené."},503);
    if(b.action==="subscribe"){
      try{await crypto.subtle.importKey("raw",Uint8Array.from(Buffer.from(b.subscription.keys.p256dh,"base64url")),
        {name:"ECDH",namedCurve:"P-256"},false,[]);}
      catch{return reply({error:"Neplatný kľúč zariadenia."},400);}
    }
    await saveReminderSubscription(user.name,user.version,b.action==="subscribe"?b.subscription:null,
      b.action==="disable"?b.endpoint:undefined);
    return reply({ok:true});
  }catch{return reply({error:"Nastavenie upozornení sa nepodarilo uložiť."},503);}
}
