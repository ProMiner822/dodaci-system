import {createHash} from "node:crypto";
import {get} from "@vercel/blob";
import {z} from "zod";
import {docStates,disposition} from "./driver-owner-doc-state";
import {normalizeVenue,ownerRouteRecordRange,routeState,venueKey} from "./driver-route-records";

export type LedgerDoc={id:string;number:string;date:string;venue:string;paid:number;free:number;grossCents:number;source:"legacy"|"driver";routeVenue?:string};
export type LedgerIssue={date:string;venue:string|null};

const entry=z.object({
  deliveryNumber:z.string().trim().min(1).max(64),date:z.string(),company:z.string().trim().min(1).max(180),
  quantity:z.number().int().min(0).max(100000),freeQuantity:z.number().int().min(0).max(100000).optional().default(0),
  totalWithVat:z.number().finite().min(0).max(100_000_000),status:z.enum(["sent","failed"]).optional(),
});
const valid=(date:string)=>/^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
const topicKey=(date:string,key:string)=>date+"/"+key;
const moneyDecimal=new Intl.NumberFormat("en-US",{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
const cents=(amount:number)=>Math.round(Number(moneyDecimal.format(amount))*100);
function withId(doc:Omit<LedgerDoc,"id">):LedgerDoc{
  const id=createHash("sha256").update(JSON.stringify([doc.source,doc.date,doc.number,normalizeVenue(doc.venue)])).digest("hex");
  return {...doc,id};
}
async function archive(){
  const r=await get("dodaci-system/history.json",{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!r)return {items:[] as unknown[],bounded:false};
  if(r.statusCode!==200||!r.stream||r.blob.size>5_000_000)throw Error("Archive unavailable");
  const items=z.array(z.unknown()).max(2000).parse(await new Response(r.stream).json());
  return {items,bounded:items.length===2000};
}
export async function readOwnerLedgerRaw(from:string,to:string):Promise<{docs:LedgerDoc[];unresolved:LedgerIssue[];historyBounded:boolean}>{
  if(!valid(from)||!valid(to)||from>to||Date.parse(to)-Date.parse(from)>124*86400000)throw Error("Invalid owner ledger range");
  const [history,routes]=await Promise.all([archive(),ownerRouteRecordRange(from,to)]);
  const docs:LedgerDoc[]=[];
  const issues=new Map<string,LedgerIssue>();
  const uncertain=(date:string,venue:string|null,key?:string)=>issues.set(topicKey(date,key??(venue?venueKey(venue):"?")),{date,venue});
  const archiveStops=new Map<string,string>();
  const failed=new Map<string,{date:string;venue:string}>();
  const signatures=new Map<string,LedgerDoc>();
  const duplicate=new Set<string>();
  for(const raw of history.items){
    if(!raw||typeof raw!=="object"||!("date" in raw)||typeof raw.date!=="string"||raw.date<from||raw.date>to)continue;
    const parsed=entry.safeParse(raw);
    if(!parsed.success){uncertain(raw.date,null);continue;}
    const v=parsed.data;
    const stop=topicKey(v.date,venueKey(v.company));
    if(v.status==="failed"){failed.set(stop,{date:v.date,venue:v.company});continue;}
    const doc=withId({number:v.deliveryNumber,date:v.date,venue:v.company,paid:v.quantity,free:v.freeQuantity,
      grossCents:cents(v.totalWithVat),source:"legacy"});
    const prior=signatures.get(doc.number);
    if(prior){
      if(prior.id!==doc.id||prior.paid!==doc.paid||prior.free!==doc.free||prior.grossCents!==doc.grossCents){
        duplicate.add(doc.number);
        uncertain(prior.date,prior.venue);uncertain(doc.date,doc.venue);
      }
    }else signatures.set(doc.number,doc);
    archiveStops.set(stop,v.company);
  }
  for(const doc of signatures.values())if(!duplicate.has(doc.number))docs.push(doc);

  for(const {date,key,record} of routes){
    const stop=topicKey(date,key);
    const venue=record?.supplementOf??record?.venue??archiveStops.get(stop)??null;
    if(!record){uncertain(date,venue,key);continue;}
    const state=routeState(record);
    if(state==="ready"){if(record.handover?.length&&!record.handover.at(-1)?.voided)uncertain(date,venue,key);continue;}
    if(state!=="sent"||!record.sale||!venue){uncertain(date,venue,key);continue;}
    if(archiveStops.has(stop)||signatures.has(record.sale.number)){uncertain(date,venue,key);continue;}
    const doc=withId({number:record.sale.number,date,venue,paid:record.sale.paid,free:record.sale.free,
      grossCents:record.sale.grossCents,source:"driver",...(record.supplementOf&&record.venue?{routeVenue:record.venue}:{})});
    signatures.set(doc.number,doc);
    failed.delete(stop);
    docs.push(doc);
  }
  for(const [key,value] of failed)if(!archiveStops.has(key))uncertain(value.date,value.venue);
  docs.sort((a,b)=>b.date.localeCompare(a.date)||a.venue.localeCompare(b.venue,"sk")||a.number.localeCompare(b.number));
  return {docs,unresolved:[...issues.values()],historyBounded:history.bounded};
}

// The signed archive is immutable; only the internal reporting classification is overlaid.
export async function readOwnerLedger(from:string,to:string){
  const ledger=await readOwnerLedgerRaw(from,to);
  const state=await docStates(ledger.docs);
  const docs:LedgerDoc[]=[],excluded:LedgerDoc[]=[];
  for(const doc of ledger.docs)(disposition(state(doc))==="active"?docs:excluded).push(doc);
  return {...ledger,docs,excluded};
}
