import {BlobPreconditionFailedError,put} from "@vercel/blob";
import {z} from "zod";
import {driverToday,fetchDriverRoute} from "./driver-route";
import {readOwnerLedger} from "./driver-owner-ledger";
import {readPortalJson} from "./driver-portal";
import {extraQty,normalizeVenue,routeRecords,venueKey} from "./driver-route-records";
import {getCompanies} from "./storage";

const path="dodaci-system/owner-regular-weekdays-v1.json";
const day=z.number().int().min(1).max(7);
const setting=z.object({venue:z.string().min(1).max(180),days:z.array(day).max(7)});
const stored=z.object({rules:z.array(setting).max(300)});
const dateAt=(d:string)=>new Date(d+"T00:00:00.000Z");
const shift=(d:string,n:number)=>new Date(dateAt(d).getTime()+n*86400000).toISOString().slice(0,10);
const weekday=(d:string)=>((dateAt(d).getUTCDay()+6)%7)+1;

export const missingChange=z.object({venue:z.string().trim().min(1).max(180),days:z.array(day).max(7)
  .refine(v=>new Set(v).size===v.length).nullable(),version:z.string().min(1).max(256).nullable()}).strict();

async function configuration(){
  const raw=await readPortalJson<unknown>(path);
  return {version:raw?.etag??null,rules:raw?stored.parse(raw.value).rules:[]};
}
async function roster(){
  const companies=await getCompanies();
  const names=new Map<string,string|null>();
  for(const company of companies){
    if(typeof company.name!=="string")continue;
    const name=company.name.trim();
    if(!name||name.length>180)continue;
    const id=normalizeVenue(name);
    names.set(id,names.has(id)?null:name);
  }
  return new Map([...names].filter((x):x is [string,string]=>!!x[1]));
}
export async function missingSettings(){
  const [config,names]=await Promise.all([configuration(),roster()]);
  const map=new Map(config.rules.map(r=>[normalizeVenue(r.venue),r.days]));
  return {version:config.version,venues:[...names].map(([key,venue])=>({venue,days:map.get(key)??null}))
    .sort((a,b)=>a.venue.localeCompare(b.venue,"sk"))};
}
export async function updateMissingSettings(change:z.infer<typeof missingChange>){
  const [config,names]=await Promise.all([configuration(),roster()]);
  if(config.version!==change.version)return "conflict";
  const key=normalizeVenue(change.venue),venue=names.get(key);
  if(!venue)return "venue";
  const rules=config.rules.filter(r=>normalizeVenue(r.venue)!==key);
  if(change.days&&rules.length>=300)return "limit";
  if(change.days)rules.push({venue,days:[...change.days].sort((a,b)=>a-b)});
  const body=JSON.stringify({rules});
  if(Buffer.byteLength(body)>34_000)return "limit";
  try{
    await put(path,body,{
      access:"private",allowOverwrite:!!config.version,addRandomSuffix:false,...(config.version?{ifMatch:config.version}:{}),
      contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
    });
  }catch(e){if(e instanceof BlobPreconditionFailedError)return "conflict";throw e;}
  return "saved";
}

export async function ownerMissingToday(){
  const date=driverToday(),w=weekday(date);
  const plan=await fetchDriverRoute(date);
  if(plan.date!==date||plan.cutoff!=="06:00")throw Error("Wrong dispatch date");
  if(!plan.closed)return {date,closed:false,canInfer:false,state:"before" as const,rows:[]};
  const [config,names,ledger,records]=await Promise.all([
    configuration(),roster(),readOwnerLedger(shift(date,-28),date),routeRecords(date),
  ]);
  if(!names.size)throw Error("Venue register unavailable");
  const suppressed=new Set(plan.stops.map(r=>venueKey(r.venue)));
  for(const [key,record] of records)if(extraQty(record)>0||record.state!=="ready")suppressed.add(key);
  for(const doc of ledger.docs)if(doc.date===date)suppressed.add(venueKey(doc.venue));
  for(const issue of ledger.unresolved){
    if(issue.date!==date)continue;
    if(!issue.venue)return {date,closed:true,canInfer:false,state:"unverified" as const,rows:[]};
    suppressed.add(venueKey(issue.venue));
  }
  const lastDays=new Set([7,14,21,28].map(n=>shift(date,-n)));
  const evidence=new Map<string,Set<string>>();
  const uncertain=new Set<string>();
  let blockInference=false;
  for(const issue of ledger.unresolved){
    if(!lastDays.has(issue.date))continue;
    if(issue.venue)uncertain.add(normalizeVenue(issue.venue));else blockInference=true;
  }
  for(const doc of ledger.docs){
    if(!lastDays.has(doc.date)||doc.paid+doc.free<=0)continue;
    const key=normalizeVenue(doc.venue);
    const dates=evidence.get(key)??new Set<string>();dates.add(doc.date);evidence.set(key,dates);
  }
  const explicit=new Map(config.rules.map(r=>[normalizeVenue(r.venue),r.days]));
  const rows:{venue:string;reason:"scheduled"|"suggested";dates:string[]}[]=[];
  for(const [key,venue] of names){
    if(suppressed.has(venueKey(venue)))continue;
    const days=explicit.get(key);
    if(days){
      if(days.includes(w))rows.push({venue,reason:"scheduled",dates:[]});
      continue;
    }
    const dates=[...(evidence.get(key)??[])].sort((a,b)=>b.localeCompare(a));
    if(!blockInference&&!uncertain.has(key)&&dates.length>=3)rows.push({venue,reason:"suggested",dates});
  }
  return {date,closed:true,canInfer:!blockInference,state:"ready" as const,rows:rows.sort((a,b)=>
    Number(a.reason==="suggested")-Number(b.reason==="suggested")||a.venue.localeCompare(b.venue,"sk"))};
}
