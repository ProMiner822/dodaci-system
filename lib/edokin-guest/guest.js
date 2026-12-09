import {sections} from "./catalog.js";
import {MODIFIERS} from "./modifiers.js";
import {RULES} from "./rules.js";
const storage="edokin-guest-orders-v1";
const items=new Map(sections.flatMap(s=>s.items.map(x=>[x.id,x])));
const travel={"karlova-ves":[8,14],"dubravka":[13,21],"stare-mesto":[19,30]};
let rows=[];
try{const read=JSON.parse(sessionStorage.getItem(storage)||"[]");if(Array.isArray(read))rows=read}catch{}
function save(){try{sessionStorage.setItem(storage,JSON.stringify(rows))}catch{}}
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const balance=()=>RULES.reward.starter+rows.reduce((n,r)=>n+(r.status==="cancelled"?0:r.earned-r.redeemed),0);
function orderOf(r){
 const {requestId,zoneId,fingerprint,earn,...visible}=r;
 return visible;
}
export async function guestRequest(path,b){
 const u=new URL(path,"https://guest.invalid"), p=u.pathname;
 if(p==="/api/menu")return {revision:0,overrides:[],pauseUntil:0};
 if(p==="/api/quote"){
  const fulfillment=u.searchParams.get("fulfillment"), zone=RULES.zones.find(z=>z.id===u.searchParams.get("zoneId")), address=u.searchParams.get("address");
  const eligible=fulfillment==="pickup"||fulfillment==="delivery"&&!!zone&&RULES.addresses.includes(address);
  const [low,high]=zone&&fulfillment==="delivery"?travel[zone.id]:[0,0];
  return {fulfillment,eligible,earliestMinutes:eligible?12+low:null,latestMinutes:eligible?20+high:null,fee:zone?.fee??0,minimum:zone?.minimum??0,pauseUntil:0,busy:false,reason:eligible?"":"Zvoľ ukážkovú adresu."};
 }
 if(p==="/api/loyalty")return {balance:balance(),starter:RULES.reward.starter,points:RULES.reward.points,discount:RULES.reward.cents,history:rows.map(orderOf)};
 if(p==="/api/orders/recover"){
  const row=rows.find(x=>x.requestId===u.searchParams.get("r"));
  return row?{token:row.token,order:orderOf(row)}:fail("Objednávka sa nenašla.",404);
 }
 if(p==="/api/track"||p==="/api/orders/cancel"){
  const row=rows.find(x=>x.token===(b?.token??u.searchParams.get("t")));
  if(!row)return fail("Táto skúška je dostupná iba v okne, kde vznikla.",404);
  if(p.endsWith("/cancel")){
   if(!["new","cancelled"].includes(row.status))return fail("Objednávka už bola prijatá.",409);
   row.status="cancelled";row.updated=Date.now();save();
  }
  return orderOf(row);
 }
 if(p!=="/api/orders"||!b)return fail("Táto funkcia nie je v zákazníckej skúške.",404);
 const fingerprint=JSON.stringify([b.cart,b.fulfillment,b.delivery,b.redeem]), prior=rows.find(r=>r.requestId===b.requestId);
 if(prior)return prior.fingerprint===fingerprint?{token:prior.token,order:orderOf(prior)}:fail("Tento pokus patrí k inému košíku.",409);
 if(rows.length>=20)return fail("Na jednu skúšku je povolených 20 objednávok. Ďalšiu môžeš začať v novom súkromnom okne.",409);
 if(!Array.isArray(b.cart)||!b.cart.length||b.cart.length>30||!["pickup","delivery"].includes(b.fulfillment))return fail("Skontroluj košík.");
 const lines=b.cart.map(([id,qty,selected=[],note=""])=>{
  const x=items.get(id), mods=(MODIFIERS[id]??[]).filter(opt=>selected.includes(opt.id));
  if(!x||!Number.isInteger(qty)||qty<1||qty>30||mods.length!==selected.length||typeof note!=="string"||note.length>RULES.lineNoteLimit)return fail("Skontroluj položky.");
  return {id,name:x.name,qty,unit:x.cents+mods.reduce((n,opt)=>n+opt.cents,0),...(mods.length?{modifiers:mods}:{}),...(note?{note}:{})};
 });
 const subtotal=lines.reduce((n,x)=>n+x.unit*x.qty,0);
 const zone=b.fulfillment==="delivery"?RULES.zones.find(z=>z.id===b.delivery?.zone):null;
 if(b.fulfillment==="delivery"&&(!zone||!RULES.addresses.includes(b.delivery?.address)||subtotal<zone.minimum))return fail("Skontroluj zónu, vzorovú adresu a minimum.");
 const redeemed=b.redeem?RULES.reward.points:0,discount=b.redeem?RULES.reward.cents:0, fee=zone?.fee??0;
 if(redeemed>balance()||discount>subtotal)return fail("Zľavu teraz nie je možné použiť.",409);
 const token=Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,"0")).join(""), time=Date.now();
 const row={requestId:b.requestId,fingerprint,token,ref:"DEMO-"+token.slice(0,8).toUpperCase(),lines,fulfillment:b.fulfillment,subtotal,fee,zone:zone?.label??null,zoneId:zone?.id,discount,total:subtotal+fee-discount,status:"new",created:time,updated:time,eta:null,estimate:null,earn:Math.floor((subtotal-discount)/100),earned:0,redeemed};
 rows.unshift(row);save();return {token,order:orderOf(row)};
}
export function nextStage(token){
 const row=rows.find(x=>x.token===token);
 if(!row)return;
 const path=row.fulfillment==="delivery"?["new","accepted","ready","out","delivered"]:["new","accepted","ready","collected"];
 const i=path.indexOf(row.status);if(i<0||i===path.length-1)return;
 row.status=path[i+1];row.updated=Date.now();delete row.deliveryWindow;
 if(row.status==="accepted"){row.estimate=15;row.eta=row.updated+900000;}
 if(row.zoneId&&["accepted","ready","out"].includes(row.status))row.deliveryWindow=travel[row.zoneId].map(t=>(row.status==="accepted"?row.eta:row.updated)+t*60000);
 if(["collected","delivered"].includes(row.status))row.earned=row.earn;
 save();
}
