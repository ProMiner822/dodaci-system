import { createHash, createHmac } from "node:crypto";
import { BlobPreconditionFailedError, get, list, put } from "@vercel/blob";
import nodemailer from "nodemailer";
import { z } from "zod";
import { calculateDeliveryPrices } from "./calculations";
import { driverToday, fetchDriverRoute } from "./driver-route";
import { formatDateSK, formatEUR } from "./formatting";
import { readPortalJson } from "./driver-portal";
import { generateDeliveryPDF, type PDFData } from "./pdf";
import { getCompanies } from "./storage";

const pref="dodaci-system/driver-route-notes-v1/";
const normalize=(s:string)=>s.trim().toLocaleLowerCase("sk").normalize("NFD").replace(/\p{Diacritic}/gu,"").replace(/\s+/gu," ");
const key=(venue:string)=>createHash("sha256").update(normalize(venue)).digest("hex").slice(0,20);
const root=(date:string,venue:string)=>pref+date+"/"+key(venue);
const jsonPath=(date:string,venue:string)=>root(date,venue)+".json";
const pdfPath=(date:string,venue:string)=>root(date,venue)+".pdf";
const statusShape=z.object({state:z.enum(["sending","sent","review"]),created:z.number(),messageId:z.string().optional()});
type Claim=z.infer<typeof statusShape>;
const current=(r:Claim)=>r.state==="sending"&&Date.now()-r.created>240000?"review":r.state;
const email=z.email().max(254);
const gratis=new Set(["sushitime","iasai","moggcafe","kazumi podunajske"]);
const signedDate=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",day:"numeric",month:"numeric",year:"numeric"});
export const liveSelection=z.object({date:z.string().regex(/^20\d\d-\d\d-\d\d$/),venue:z.string().min(1).max(100)}).strict();
type Selection=z.infer<typeof liveSelection>;
export type LiveProgress = "sent"|"sending"|"review";
export class LiveNoteError extends Error{
  constructor(message:string,public status=409){super(message);}
}
async function statusFor(date:string,venue:string){
  const r=await readPortalJson<unknown>(jsonPath(date,venue));
  return r?current(statusShape.parse(r.value)):"ready" as const;
}
export async function driverProgress(date:string,venues:string[]){
  const states: Record<string,LiveProgress>=Object.create(null);
  if(!venues.length||date!==driverToday())return states;
  const r=await list({prefix:pref+date+"/",limit:250,abortSignal:AbortSignal.timeout(6000)});
  const found=new Set(r.blobs.map(x=>x.pathname));
  const pending=venues.filter(v=>found.has(jsonPath(date,v)));
  // Bound concurrent Blob requests; each date is one driver route.
  for(let i=0;i<pending.length;i+=8){
    await Promise.all(pending.slice(i,i+8).map(async v=>{
      const state=await statusFor(date,v);
      if(state!=="ready")states[v]=state;
    }));
  }
  return states;
}
async function activeStop(selection:Selection){
  if(selection.date!==driverToday())throw new LiveNoteError("Dodací list sa podpisuje v deň rozvozu.");
  const route=await fetchDriverRoute(selection.date);
  if(!route.closed)throw new LiveNoteError("Dodacie listy sa otvoria po uzávierke o 06:00.");
  const hits=route.stops.filter(s=>s.venue===selection.venue);
  if(hits.length!==1)throw new LiveNoteError("Táto prevádzka nie je v dnešnom rozvoze.",404);
  return hits[0];
}
function smtpUser(){
  const p=email.safeParse(process.env.GMAIL_USER?.trim().toLowerCase());
  if(!p.success||!process.env.GMAIL_APP_PASSWORD)throw new LiveNoteError("Odosielanie nie je nastavené. Ozvi sa správcovi.",503);
  return p.data;
}
const historyItem=z.object({date:z.string(),company:z.string(),status:z.string().optional()});
async function checkedHistory(){
  const existing=await get("dodaci-system/history.json",{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!existing)return [];
  if(existing.statusCode!==200||!existing.stream||existing.blob.size>2_000_000)throw Error("History not available");
  return z.array(historyItem).max(2000).parse(await new Response(existing.stream).json());
}
async function eligibleCompany(venue:string,date:string){
  const [registry,history]=await Promise.all([getCompanies(),checkedHistory()]);
  const name=normalize(venue);
  const hits=registry.filter(c=>typeof c.name==="string"&&normalize(c.name)===name);
  if(hits.length!==1)throw new LiveNoteError("Prevádzka nemá jednoznačný záznam v adresári dodacích listov. Ozvi sa správcovi.");
  const c=hits[0], e=email.safeParse(c.email?.trim().toLowerCase());
  if(!e.success||!Number.isFinite(c.priceWithVat)||c.priceWithVat<=0||c.priceWithVat>1000||!c.address?.trim()||!c.ico?.trim())
    throw new LiveNoteError("V adresári chýba e-mail, cena, adresa alebo IČO. Ozvi sa správcovi.");
  if(history.some(h=>h.date===date&&typeof h.company==="string"&&normalize(h.company)===name&&h.status!=="failed"))
    throw new LiveNoteError("Dodací list už je v pôvodnom archíve. Ďalší sa neodošle.");
  return {...c,email:e.data};
}
export async function liveDetails(selection:Selection){
  const stop=await activeStop(selection),state=await statusFor(selection.date,stop.venue);
  if(state!=="ready")return {state};
  await eligibleCompany(stop.venue,selection.date);
  smtpUser();
  return {state,ordered:stop.qty,allowFree:gratis.has(normalize(stop.venue))};
}
export async function signedLivePdf(selection:Selection){
  const stop=await activeStop(selection);
  if(await statusFor(selection.date,stop.venue)!=="sent")throw new LiveNoteError("Odoslaný dodací list zatiaľ nie je dostupný.",404);
  const pdf=await get(pdfPath(selection.date,stop.venue),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(pdf?.statusCode!==200||!pdf.stream)throw new LiveNoteError("Dodací list sa teraz nedá načítať.",503);
  return pdf.stream;
}
export async function liveDraft(selection:Selection,delivered:number,freeQuantity:number,signatureData:string){
  const stop=await activeStop(selection), state=await statusFor(selection.date,stop.venue);
  if(state!=="ready")return {state} as const;
  if(freeQuantity>delivered||(!gratis.has(normalize(stop.venue))&&freeQuantity>0))
    throw new LiveNoteError("Skontroluj počet kusov grátis.",400);
  const c=await eligibleCompany(stop.venue,selection.date),from=smtpUser(),date=selection.date;
  const deliveryNumber="DL-"+date.replace(/-/g,"")+"-R"+key(stop.venue).slice(0,12);
  const quantity=delivered-freeQuantity, priceWithVat=c.priceWithVat;
  const data:PDFData={
    date,deliveryNumber,customerName:c.name,customerEmail:c.email,address:c.address,ico:c.ico,icdph:c.icdph||"",
    quantity,freeQuantity,priceWithVat,...calculateDeliveryPrices(quantity,priceWithVat),signatureData,signatureDate:signedDate.format(new Date()),
  };
  const draft={
    from,to:c.email,subject:"Avokádo dodací list "+formatDateSK(date),
    text:`Dobrý deň,\n\nv prílohe posielame dodací list ${deliveryNumber}.\nOdberateľ: ${c.name}\nDodané: ${delivered} ks${freeQuantity?` (z toho ${freeQuantity} ks grátis)`:""}\nSuma spolu: ${formatEUR(data.totalWithVat)}\n\nTropic Avokáda`,
    filename:"dodaci-list-"+deliveryNumber+".pdf",
  };
  const secret=process.env.JWT_SECRET;
  if(!secret||secret.length<16)throw Error("Portal disabled");
  const approval=createHmac("sha256",secret).update(JSON.stringify({kind:"live-driver-note-v1",ordered:stop.qty,data,draft})).digest("hex");
  return {state,draft,data,approval} as const;
}
type Ready=Extract<Awaited<ReturnType<typeof liveDraft>>,{state:"ready"}>;
export async function sendLiveNote(selection:Selection,prepared:Ready){
  const user=smtpUser(),pass=process.env.GMAIL_APP_PASSWORD;
  if(user!==prepared.draft.from||!pass)throw new LiveNoteError("Odosielateľ sa zmenil. Priprav nový náhľad.");
  const {date,venue}=selection, path=jsonPath(date,venue);
  const pdf=await generateDeliveryPDF(prepared.data);
  const claim:Claim={state:"sending",created:Date.now()};
  const save=(c:Claim,etag?:string)=>put(path,JSON.stringify(c),{
    access:"private",allowOverwrite:!!etag,addRandomSuffix:false,...(etag?{ifMatch:etag}:{}),
    contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
  });
  let etag:string;
  try{etag=(await save(claim)).etag;}
  catch(e){
    const state=await statusFor(date,venue);
    if(state!=="ready")return state;
    if(e instanceof BlobPreconditionFailedError)return "sending" as const;
    throw e;
  }
  const transporter=nodemailer.createTransport({
    host:"smtp.gmail.com",port:465,secure:true,auth:{user,pass},
    connectionTimeout:6500,greetingTimeout:6500,socketTimeout:12000,
  });
  try{
    // Private archive, saving the exact signed attachment before contacting SMTP.
    await put(pdfPath(date,venue),Buffer.from(pdf),{access:"private",allowOverwrite:false,addRandomSuffix:false,contentType:"application/pdf",abortSignal:AbortSignal.timeout(6000)});
    const {from,to,filename,subject,text}=prepared.draft;
    const r=await transporter.sendMail({from:{name:"Tropic Avokáda",address:from},to,subject,text,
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
