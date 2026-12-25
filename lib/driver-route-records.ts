import { createHash } from "node:crypto";
import { get, list, put } from "@vercel/blob";
import { z } from "zod";
import { readPortalJson } from "./driver-portal";
import {legacyActuals} from "./driver-ride-summary";

const prefix="dodaci-system/driver-route-notes-v1/";
export const normalizeVenue=(s:string)=>s.trim().toLocaleLowerCase("sk").normalize("NFD").replace(/\p{Diacritic}/gu,"").replace(/\s+/gu," ");
export const venueKey=(venue:string)=>createHash("sha256").update(normalizeVenue(venue)).digest("hex").slice(0,20);
const root=(date:string,venue:string)=>prefix+date+"/"+venueKey(venue);
export const receiptPath=(date:string,venue:string)=>root(date,venue)+".pdf";
const recordPath=(date:string,venue:string)=>root(date,venue)+".json";
export const supplementalCubiconBase="EDOKIN Cubicon";
export const supplementalCubicon="EDOKIN Cubicon · ďalšia dodávka";
export const maxAddition=2000;
export const maxRouteStopQty=100000;
const addition=z.object({id:z.uuid(),qty:z.number().int().min(1).max(maxAddition),free:z.number().int().min(0).max(maxAddition).optional(),at:z.number(),by:z.string().min(1).max(30)}).refine(a=>(a.free??0)<=a.qty);
const sale=z.object({
  number:z.string().min(1).max(64),paid:z.number().int().min(0).max(maxRouteStopQty),free:z.number().int().min(0).max(maxRouteStopQty),
  unit:z.number().finite().min(0).max(1000),grossCents:z.number().int().min(0).max(10_000_000_000),
}).refine(v=>v.paid+v.free<=maxRouteStopQty);
export const handoverEvent=z.object({id:z.uuid(),delivered:z.number().int().min(0).max(maxRouteStopQty),free:z.number().int().min(0).max(maxRouteStopQty),voided:z.literal(true).optional(),reason:z.string().trim().min(3).max(240),at:z.number().int().positive(),by:z.string().min(1).max(30)}).strict().refine(v=>v.free<=v.delivered&&(v.voided?v.delivered===0:v.delivered>0));
export type HandoverEvent=z.infer<typeof handoverEvent>;
export const handoverTermsSchema=z.object({name:z.string().min(1).max(180),address:z.string().min(1).max(300),
  ico:z.string().min(1).max(64),icdph:z.string().max(64),priceWithVat:z.number().finite().positive().max(1000)}).strict();
export type HandoverTerms=z.infer<typeof handoverTermsSchema>;
const schema=z.object({
  state:z.enum(["ready","sending","sent","review"]),created:z.number(),messageId:z.string().optional(),sale:sale.optional(),
  venue:z.string().min(1).max(100).optional(),supplementOf:z.literal(supplementalCubiconBase).optional(),address:z.string().max(180).optional(),additions:z.array(addition).max(100).optional(),handover:z.array(handoverEvent).max(20).optional(),handoverTerms:handoverTermsSchema.optional(),
});
export type RouteRecord=z.infer<typeof schema>;
export type RouteRecordSnapshot=Awaited<ReturnType<typeof readRouteRecord>>;
export const latestHandover=(record?:RouteRecord)=>{const event=record?.handover?.at(-1);return event?.voided?undefined:event;};
export type RouteProgress=Exclude<RouteRecord["state"],"ready">;
export class DriverRouteError extends Error{
  constructor(message:string,public status=409){super(message);}
}
export const routeState=(value?:RouteRecord)=>!value?"ready":value.state==="sending"&&Date.now()-value.created>240000?"review":value.state;
export const extraQty=(value?:RouteRecord)=>value?.additions?.reduce((total,entry)=>total+entry.qty,0)??0;

export const extraFree=(value?:RouteRecord)=>value?.additions?.reduce((total,entry)=>total+(entry.free??0),0)??0;

async function read(path:string){
  const r=await readPortalJson<unknown>(path);
  if(!r)return null;
  const value=schema.parse(r.value);
  if(value.supplementOf&&value.venue!==supplementalCubicon)throw Error("Invalid supplementary stop");
  return {value,etag:r.etag};
}
export const readRouteRecord=(date:string,venue:string)=>read(recordPath(date,venue));
export async function writeRouteRecord(date:string,venue:string,record:RouteRecord,etag?:string){
  return put(recordPath(date,venue),JSON.stringify(record),{
    access:"private",allowOverwrite:!!etag,addRandomSuffix:false,...(etag?{ifMatch:etag}:{}),
    contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
  });
}
export async function routeRecords(date:string){
  const datePrefix=prefix+date+"/";
  const listing=await list({prefix:datePrefix,limit:800,abortSignal:AbortSignal.timeout(6000)});
  if(listing.hasMore)throw Error("Too many route records");
  const suffix=/^([0-9a-f]{20})\.json$/;
  const paths=listing.blobs.flatMap(b=>{
    const f=suffix.exec(b.pathname.slice(datePrefix.length));
    return f?[{path:b.pathname,key:f[1]}]:[];
  });
  const result=new Map<string,RouteRecord>();
  for(let i=0;i<paths.length;i+=8){
    await Promise.all(paths.slice(i,i+8).map(async p=>{
      const r=await read(p.path);
      if(!r||(r.value.venue&&venueKey(r.value.venue)!==p.key)||(r.value.additions?.length&&!r.value.venue))
        throw Error("Route record unavailable");
      result.set(p.key,r.value);
    }));
  }
  return result;
}
const historyItem=z.object({date:z.string(),company:z.string(),status:z.string().optional(),deliveryNumber:z.unknown().optional(),quantity:z.unknown().optional(),freeQuantity:z.unknown().optional()});
async function legacyHistory(date:string){
  const existing=await get("dodaci-system/history.json",{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!existing)return [];
  if(existing.statusCode!==200||!existing.stream||existing.blob.size>2_000_000)throw Error("History not available");
  const history=z.array(historyItem).max(2000).parse(await new Response(existing.stream).json());
  return history.filter(h=>h.date===date);
}
export async function legacyReceipts(date:string){
  const history=await legacyHistory(date);
  return new Set(history.filter(h=>h.status!=="failed").map(h=>normalizeVenue(h.company)));
}
export async function legacyRideActuals(date:string){
  return legacyActuals(await legacyHistory(date),normalizeVenue);
}

// Used only by the owner ledger. A month prefix avoids listing per day or
// scanning across the entire archive; only the dated route JSON is read.
export async function ownerRouteRecordRange(from:string,to:string){
  const paths:{path:string;date:string;key:string}[]=[];
  const shape=/^(20\d\d-\d\d-\d\d)\/([0-9a-f]{20})\.json$/;
  let month=from.slice(0,7);
  for(let m=0;m<6&&month<=to.slice(0,7);m++){
    let cursor:string|undefined;
    for(let page=0;;page++){
      if(page>=7)throw Error("Owner route archive exceeds scan limit");
      const found=await list({prefix:prefix+month+"-",limit:600,...(cursor?{cursor}:{}),abortSignal:AbortSignal.timeout(6000)});
      for(const blob of found.blobs){
        if(!blob.pathname.startsWith(prefix+month+"-"))continue;
        const hit=shape.exec(blob.pathname.slice(prefix.length));
        if(hit&&hit[1]>=from&&hit[1]<=to)paths.push({path:blob.pathname,date:hit[1],key:hit[2]});
      }
      if(paths.length>2800)throw Error("Owner route archive exceeds read limit");
      if(!found.hasMore)break;
      if(!found.cursor||found.cursor===cursor)throw Error("Owner route archive could not be enumerated");
      cursor=found.cursor;
    }
    const next=new Date(month+"-01T00:00:00Z");
    next.setUTCMonth(next.getUTCMonth()+1);
    month=next.toISOString().slice(0,7);
  }
  if(month<=to.slice(0,7))throw Error("Owner route range too wide");
  const rows:{date:string;key:string;record:RouteRecord|null}[]=[];
  for(let i=0;i<paths.length;i+=20){
    rows.push(...await Promise.all(paths.slice(i,i+20).map(async p=>{
      try{
        const r=await read(p.path), record=r?.value;
        return {date:p.date,key:p.key,record:record&&(!record.venue||venueKey(record.venue)===p.key)?record:null};
      }catch{return {date:p.date,key:p.key,record:null};}
    })));
  }
  return rows;
}
