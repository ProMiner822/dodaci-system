import {get} from "@vercel/blob";
import {z} from "zod";
import {readOwnerLedger} from "./driver-owner-ledger";
import {driverToday,fetchDriverRoute} from "./driver-route";
import {extraFree,extraQty,normalizeVenue,routeRecords,routeState,venueKey} from "./driver-route-records";

const archived=z.object({
  deliveryNumber:z.string().min(1).max(64),date:z.string(),company:z.string().trim().min(1).max(180),
  quantity:z.number().int().min(0).max(100000),freeQuantity:z.number().int().min(0).max(100000).optional().default(0),
  totalWithVat:z.number().finite().min(0).max(100_000_000),status:z.enum(["sent","failed"]).optional(),
});
export function ownerSummaryDate(date:string,today=driverToday()){
  if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)return false;
  const first=new Date(Date.parse(today+"T00:00:00Z")-89*86400000).toISOString().slice(0,10);
  return date>=first&&date<=today;
}
async function archive(){
  const r=await get("dodaci-system/history.json",{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!r)return {items:[] as unknown[],bounded:false};
  if(r.statusCode!==200||!r.stream||r.blob.size>5_000_000)throw Error("Archive unavailable");
  const items=z.array(z.unknown()).max(2000).parse(await new Response(r.stream).json());
  return {items,bounded:items.length===2000};
}

type Sale={number:string;paid:number;free:number;unit:number|null;grossCents:number};
type Row={handover?:{delivered:number;free:number;at:number;reason:string;by:string};venue:string;ordered:number|null;added:number;addedFree:number;latest:"ready"|"sending"|"sent"|"review";sales:Sale[];excluded:number;unknown:boolean;overlap:boolean};

function reconcile(rows:Row[],canCompare:boolean){
  if(!canCompare)return null;
  let short=0,extra=0,matched=0,pending=0,review=0;
  const differences:{venue:string;planned:number;delivered:number;free:number;delta:number}[]=[];
  for(const row of rows){
    if(row.ordered===null)continue;
    const planned=row.ordered+row.added;
    if(!planned&&row.latest!=="sent"&&!row.sales.length)continue;
    if(row.unknown||row.overlap||row.latest==="review"){review++;continue;}
    if(row.latest!=="sent"||!row.sales.length){pending++;continue;}
    const delivered=row.sales.reduce((sum,sale)=>sum+sale.paid+sale.free,0);
    const free=row.sales.reduce((sum,sale)=>sum+sale.free,0);
    const delta=delivered-planned;
    if(delta===0){matched++;continue;}
    if(delta<0)short-=delta;
    else extra+=delta;
    differences.push({venue:row.venue,planned,delivered,free,delta});
  }
  differences.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||a.venue.localeCompare(b.venue,"sk"));
  return {short,extra,matched,pending,review,differences};
}

export async function ownerDailySummary(date:string){
  const [base,records,history,ledger]=await Promise.all([
    date===driverToday()?fetchDriverRoute(date).catch(()=>null):Promise.resolve(null),
    routeRecords(date),archive(),readOwnerLedger(date,date),
  ]);
  const exclusions=new Set(ledger.excluded.map(d=>d.source+"/"+d.number));
  const rows=new Map<string,Row>();
  const row=(name:string,key=venueKey(name))=>{
    const existing=rows.get(key);if(existing)return existing;
    const value:Row={venue:name,ordered:base?0:null,added:0,addedFree:0,latest:"ready",sales:[],excluded:0,unknown:false,overlap:false};
    rows.set(key,value);return value;
  };
  if(base)for(const s of base.stops)row(s.venue).ordered!+=s.qty;
  const numbers=new Set<string>();
  let invalid=0;
  for(const entry of history.items){
    if(!entry||typeof entry!=="object"||!("date" in entry)||entry.date!==date)continue;
    const parsed=archived.safeParse(entry);
    if(!parsed.success){invalid++;continue;}
    const v=parsed.data;
    const match=row(v.company,venueKey(normalizeVenue(v.company)));
    if(v.status==="failed"){if(match.latest==="ready")match.latest="review";continue;}
    if(numbers.has(v.deliveryNumber))continue;
    numbers.add(v.deliveryNumber);
    if(exclusions.has("legacy/"+v.deliveryNumber)){match.excluded++;continue;}
    match.latest="sent";match.sales.push({number:v.deliveryNumber,paid:v.quantity,free:v.freeQuantity,
      unit:v.quantity?v.totalWithVat/v.quantity:null,grossCents:Math.round(v.totalWithVat*100)});
  }
  let unassigned=0;
  for(const [key,record] of records){
    const found=rows.get(key)??(record.venue?row(record.venue,key):null);
    if(!found){if(routeState(record)!=="ready")unassigned++;continue;}
    found.added=extraQty(record);found.addedFree=extraFree(record);
    const state=routeState(record);
    if(state!=="sent"&&record.handover?.length&&!record.handover.at(-1)?.voided){found.handover=record.handover.at(-1);}
    if(state==="sent"){
      found.latest="sent";
      if(!record.sale){found.unknown=true;continue;}
      if(numbers.has(record.sale.number))continue;
      if(exclusions.has("driver/"+record.sale.number)){numbers.add(record.sale.number);found.excluded++;if(!found.sales.length)found.latest="ready";continue;}
      if(found.sales.length)found.overlap=true; // Separate numbered documents may describe the same delivery.
      else {numbers.add(record.sale.number);found.sales.push(record.sale);}
    }else if(state!=="ready"&&found.latest!=="sent"){found.latest=state;}
  }
  const lines=[...rows.values()].sort((a,b)=>a.venue.localeCompare(b.venue,"sk"));
  const sales=lines.flatMap(v=>v.sales);
  const sum=(f:(s:Sale)=>number)=>sales.reduce((n,s)=>n+f(s),0);
  return {
    date,closed:base?.closed??null,count:base?.orderCount??null,ordered:base?lines.reduce((n,v)=>n+(v.ordered??0),0):null,
    added:lines.reduce((n,v)=>n+v.added,0),
    paid:sum(s=>s.paid),free:sum(s=>s.free),grossCents:sum(s=>s.grossCents),
    verifiedNotes:sales.length,followUp:lines.filter(v=>v.latest==="review"||v.latest==="sending"||v.handover).length,
    unsignedStops:lines.filter(v=>v.handover).length,unsignedPieces:lines.reduce((n,v)=>n+(v.handover?.delivered??0),0),
    open:lines.filter(v=>(v.ordered??0)+v.added>0&&v.latest==="ready"&&!v.handover).length,
    incomplete:invalid+unassigned+lines.filter(v=>v.unknown||v.overlap).length,
    historyBounded:history.bounded&&date!==driverToday(),rows:lines,
    reconciliation:reconcile(lines,base?.closed===true),
  };
}
