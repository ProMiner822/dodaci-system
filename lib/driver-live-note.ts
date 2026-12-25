import { createHmac } from "node:crypto";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import nodemailer from "nodemailer";
import { z } from "zod";
import { calculateDeliveryPrices } from "./calculations";
import { driverAllowsFree, movedCubicon } from "./driver-quantities";
import { driverToday, fetchDriverRoute } from "./driver-route";
import { driverNoteEmail, renderDriverNoteEmail } from "./driver-note-email";
import { formatDateSK } from "./formatting";
import { generateDeliveryPDF, type PDFData } from "./pdf";
import { getCompanies } from "./storage";

import { DriverRouteError as LiveNoteError, extraQty, extraFree, legacyReceipts, normalizeVenue as normalize, readRouteRecord,
  receiptPath, routeState, latestHandover, handoverTermsSchema, supplementalCubicon, supplementalCubiconBase, venueKey as key, writeRouteRecord, type RouteRecord, type HandoverTerms } from "./driver-route-records";
export { DriverRouteError as LiveNoteError } from "./driver-route-records";

const email=z.email().max(254);
const signedDate=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",day:"numeric",month:"numeric",year:"numeric"});
export const liveSelection=z.object({date:z.string().regex(/^20\d\d-\d\d-\d\d$/),venue:z.string().min(1).max(100)}).strict();
type Selection=z.infer<typeof liveSelection>;
export function isLateHandoverDate(date:string,today=driverToday()){
  const t=Date.parse(date+"T00:00:00Z");
  return /^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date&&date<today&&t>=Date.parse(today+"T00:00:00Z")-89*86400000;
}
type LateOptions={allowLate?:boolean;priceWithVat?:number};
export async function activeStop(selection:Selection,allowLate=false){
  if(selection.date!==driverToday()){
    if(!allowLate)throw new LiveNoteError("Dodací list sa podpisuje v deň rozvozu.");
    if(!isLateHandoverDate(selection.date))throw new LiveNoteError("Dodatočný podpis je dostupný pre posledných 90 dní.",400);
    const snapshot=await readRouteRecord(selection.date,selection.venue),record=snapshot?.value;
    const handover=latestHandover(record);
    if(!record||record.venue!==selection.venue||!handover)throw new LiveNoteError("Nebolo nájdené potvrdené odovzdanie na doriešenie.",404);
    const separate=record.supplementOf===supplementalCubiconBase||selection.venue===movedCubicon;
    return {stop:{venue:selection.venue,qty:handover.delivered,plannedFree:handover.free,
      customer:separate?supplementalCubiconBase:selection.venue,separate},snapshot};
  }
  const [route,snapshot]=await Promise.all([
    fetchDriverRoute(selection.date),readRouteRecord(selection.date,selection.venue),
  ]);
  if(!route.closed)throw new LiveNoteError("Dodacie listy sa otvoria po uzávierke o 06:00.");
  const hits=route.stops.filter(s=>normalize(s.venue)===normalize(selection.venue));
  const record=snapshot?.value, extra=extraQty(record);
  const base=hits.length===1&&hits[0].venue===selection.venue?hits[0]:null;
  if((hits.length&&!base)||(!base&&(!extra||record?.venue!==selection.venue)))
    throw new LiveNoteError("Táto prevádzka nie je jednoznačne v dnešnom rozvoze.",404);
  const moved=selection.venue===movedCubicon&&base?.movedDelivery===true;
  if((selection.venue===movedCubicon||base?.movedDelivery)&&(!moved||extra))
    throw new LiveNoteError("Presunutá dodávka nie je potvrdená.",404);
  if(moved&&routeState((await readRouteRecord(selection.date,supplementalCubiconBase))?.value)!=="sent"&&
      !(await legacyReceipts(selection.date)).has(normalize(supplementalCubiconBase)))
    throw new LiveNoteError("Najprv over odoslanie pôvodného dodacieho listu.");
  const separate=moved||(selection.venue===supplementalCubicon&&record?.supplementOf===supplementalCubiconBase&&!base);
  if((selection.venue===supplementalCubicon||record?.supplementOf)&&!separate)
    throw new LiveNoteError("Samostatná dodávka nie je potvrdená.",404);
  return {stop:{venue:selection.venue,qty:(base?.qty??0)+extra,plannedFree:extraFree(record),
    customer:separate?supplementalCubiconBase:selection.venue,separate},snapshot};
}
function smtpUser(){
  const p=email.safeParse(process.env.GMAIL_USER?.trim().toLowerCase());
  if(!p.success||!process.env.GMAIL_APP_PASSWORD)throw new LiveNoteError("Odosielanie nie je nastavené. Ozvi sa správcovi.",503);
  return p.data;
}
async function eligibleCompany(venue:string,date:string,separate=false){
  const [registry,history]=await Promise.all([getCompanies(),legacyReceipts(date)]);
  const name=normalize(venue);
  const hits=registry.filter(c=>typeof c.name==="string"&&normalize(c.name)===name);
  if(hits.length!==1)throw new LiveNoteError("Prevádzka nemá jednoznačný záznam v adresári dodacích listov. Ozvi sa správcovi.");
  const c=hits[0], e=email.safeParse(c.email?.trim().toLowerCase());
  if(!e.success||!Number.isFinite(c.priceWithVat)||c.priceWithVat<=0||c.priceWithVat>1000||!c.address?.trim()||!c.ico?.trim())
    throw new LiveNoteError("V adresári chýba e-mail, cena, adresa alebo IČO. Ozvi sa správcovi.");
  if(!separate&&history.has(name))
    throw new LiveNoteError("Dodací list už je v pôvodnom archíve. Ďalší sa neodošle.");
  return {...c,email:e.data};
}
export async function snapshotDeliveryTerms(venue:string,date:string,separate:boolean):Promise<HandoverTerms|undefined>{
  try{const c=await eligibleCompany(venue,date,separate);return handoverTermsSchema.parse({name:c.name,address:c.address,ico:c.ico,icdph:c.icdph||"",priceWithVat:c.priceWithVat});}
  catch{return undefined; /* A driver may still confirm physical receipt even with a missing directory entry. */}
}

// Read just the current delivery state. SMTP confirmation may arrive while
// the POST body is stalled, and reading status must not depend on route,
// recipient, or SMTP availability. This path never writes or sends a note.
export async function liveStatus(selection:Selection,allowLate=false){
  if(selection.date!==driverToday()){
    const {snapshot}=await activeStop(selection,allowLate);return {state:routeState(snapshot?.value)};
  }
  const snapshot=await readRouteRecord(selection.date,selection.venue);
  if(snapshot?.value.venue&&snapshot.value.venue!==selection.venue)
    throw new LiveNoteError("Vyber platnú zastávku.",404);
  return {state:routeState(snapshot?.value)};
}
export async function liveDetails(selection:Selection,allowLate=false){
  const {stop,snapshot}=await activeStop(selection,allowLate),state=routeState(snapshot?.value);
  if(state!=="ready")return {state};
  const company=await eligibleCompany(stop.customer,selection.date,stop.separate);
  smtpUser();
  const late=selection.date!==driverToday();
  const terms=snapshot?.value.handoverTerms;
  return {state,ordered:stop.qty,plannedFree:stop.plannedFree,allowFree:driverAllowsFree(stop.venue),
    ...(late?{late:true,termsCaptured:!!terms,priceWithVat:terms?.priceWithVat??company.priceWithVat,
      address:terms?.address??company.address,recipient:company.email}: {})};
}
export async function signedLivePdf(selection:Selection,allowLate=false){
  const {stop,snapshot}=await activeStop(selection,allowLate);
  if(routeState(snapshot?.value)!=="sent")throw new LiveNoteError("Odoslaný dodací list zatiaľ nie je dostupný.",404);
  const pdf=await get(receiptPath(selection.date,stop.venue),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(pdf?.statusCode!==200||!pdf.stream)throw new LiveNoteError("Dodací list sa teraz nedá načítať.",503);
  return pdf.stream;
}
export async function liveDraft(selection:Selection,delivered:number,freeQuantity:number,signatureData:string,options:LateOptions={}){
  const {stop,snapshot}=await activeStop(selection,options.allowLate), state=routeState(snapshot?.value);
  if(state!=="ready")return {state} as const;
  const handover=latestHandover(snapshot?.value);
  if(handover&&(handover.delivered!==delivered||handover.free!==freeQuantity))throw new LiveNoteError("Počty sa líšia od potvrdeného odovzdania. Najprv uprav potvrdenie doručenia.",409);
  if(freeQuantity>delivered||(!driverAllowsFree(stop.venue)&&freeQuantity>0))
    throw new LiveNoteError("Skontroluj počet kusov grátis.",400);
  const c=await eligibleCompany(stop.customer,selection.date,stop.separate),from=smtpUser(),date=selection.date;
  const deliveryNumber="DL-"+date.replace(/-/g,"")+"-R"+key(stop.venue).slice(0,12);
  const late=date!==driverToday(),terms=handover?snapshot?.value.handoverTerms:undefined;
  if(!late&&options.priceWithVat!==undefined)throw new LiveNoteError("Cenu dnešnej dodávky určuje adresár.",400);
  if(late&&terms&&options.priceWithVat!==undefined&&options.priceWithVat!==terms.priceWithVat)
    throw new LiveNoteError("Pôvodná uložená cena sa nedá zmeniť v tomto doklade.",409);
  const priceWithVat=terms?.priceWithVat??(late?options.priceWithVat:c.priceWithVat);
  if(priceWithVat===undefined||!Number.isFinite(priceWithVat)||priceWithVat<=0||priceWithVat>1000)
    throw new LiveNoteError("Potvrď cenu platnú v pôvodný deň dodania.",400);
  const quantity=delivered-freeQuantity;
  const data:PDFData={
    date,deliveryNumber,customerName:terms?.name??c.name,customerEmail:c.email,address:terms?.address??c.address,ico:terms?.ico??c.ico,icdph:terms?.icdph??c.icdph??"",
    quantity,freeQuantity,priceWithVat,...calculateDeliveryPrices(quantity,priceWithVat),signatureData,signatureDate:signedDate.format(new Date()),
  };
  const draft={
    from,to:c.email,subject:"Avokádo dodací list "+formatDateSK(date),
    body:driverNoteEmail({deliveryNumber,customerName:c.name,delivered,freeQuantity,totalWithVat:data.totalWithVat}),
    filename:"dodaci-list-"+deliveryNumber+".pdf",
    ...(late?{historical:{deliveryDate:formatDateSK(date),signatureDate:data.signatureDate,address:data.address,priceWithVat}}:{}),
  };
  const secret=process.env.JWT_SECRET;
  if(!secret||secret.length<16)throw Error("Portal disabled");
  const signedInputs={ordered:stop.qty,revision:snapshot?.etag??"",data,draft};
  const approval=createHmac("sha256",secret).update(JSON.stringify({kind:"live-driver-note-v2",...signedInputs})).digest("hex");
  // The driver can review the exact message and amounts before signing. This
  // separate proof excludes only the pixels drawn afterwards and binds the
  // recipient, immutable billable quantities, signature date and route revision.
  const reviewProof=createHmac("sha256",secret).update(JSON.stringify({
    kind:"live-driver-note-review-v1",...signedInputs,data:{...data,signatureData:""},
  })).digest("hex");
  return {state,draft,data,approval,reviewProof,snapshot,ordered:stop.qty} as const;
}
type Ready=Extract<Awaited<ReturnType<typeof liveDraft>>,{state:"ready"}>;
export async function sendLiveNote(selection:Selection,prepared:Ready){
  const user=smtpUser(),pass=process.env.GMAIL_APP_PASSWORD;
  if(user!==prepared.draft.from||!pass)throw new LiveNoteError("Odosielateľ sa zmenil. Priprav nový náhľad.");
  const {date,venue}=selection;
  const pdf=await generateDeliveryPDF(prepared.data);
  const claim:RouteRecord={
    ...prepared.snapshot?.value,venue,state:"sending",created:Date.now(),
    sale:{number:prepared.data.deliveryNumber,paid:prepared.data.quantity,free:prepared.data.freeQuantity,
      unit:prepared.data.priceWithVat,grossCents:Math.round(prepared.data.totalWithVat*100)},
  };
  const save=(c:RouteRecord,etag?:string)=>writeRouteRecord(date,venue,c,etag);
  let etag:string;
  try{etag=(await save(claim,prepared.snapshot?.etag)).etag;}
  catch(e){
    const state=routeState((await readRouteRecord(date,venue))?.value);
    if(state!=="ready")return state;
    if(e instanceof BlobPreconditionFailedError)
      throw new LiveNoteError("Počet kusov sa zmenil. Obnov rozvoz a priprav nový náhľad.");
    throw e;
  }
  const transporter=nodemailer.createTransport({
    host:"smtp.gmail.com",port:465,secure:true,auth:{user,pass},
    connectionTimeout:6500,greetingTimeout:6500,socketTimeout:12000,
  });
  try{
    // Private archive, saving the exact signed attachment before contacting SMTP.
    await put(receiptPath(date,venue),Buffer.from(pdf),{access:"private",allowOverwrite:false,addRandomSuffix:false,contentType:"application/pdf",abortSignal:AbortSignal.timeout(6000)});
    const {from,to,filename,subject,body}=prepared.draft;
    const r=await transporter.sendMail({from:{name:"Tropic Avokáda",address:from},to,subject,...renderDriverNoteEmail(body),
      attachments:[{filename,content:Buffer.from(pdf),contentType:"application/pdf"}]});
    if(!r.messageId||r.accepted.length!==1||String(r.accepted[0]).toLowerCase()!==to)throw Error("Unconfirmed send");
    try{await save({...claim,state:"sent",messageId:r.messageId},etag);}
    catch{return "review" as const;}
    return "sent" as const;
  }catch{
    try{await save({...claim,state:"review"},etag);}catch{ /* Keep the original claim; never retry SMTP blindly. */ }
    return "review" as const;
  }finally{transporter.close();}
}
