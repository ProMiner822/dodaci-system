import {BlobPreconditionFailedError,get,put} from "@vercel/blob";
import {z} from "zod";
import {driverToday,fetchDriverRoute} from "./driver-route";
import {routeWithAddons} from "./driver-addons";
import {readOwnerLedger} from "./driver-owner-ledger";
import {normalizeVenue} from "./driver-route-records";

const limit=1_000_000;
const day=z.string().regex(/^20\d\d-\d\d-\d\d$/);
const qty=z.number().int().min(0).max(limit);
const eventFields={request:z.uuid(),at:z.number().int().positive()};
const movement=z.discriminatedUnion("kind",[
  z.object({...eventFields,kind:z.literal("opening"),qty}).strict(),
  z.object({...eventFields,kind:z.literal("incoming"),qty:qty.min(1)}).strict(),
  z.object({...eventFields,kind:z.literal("void"),target:z.uuid()}).strict(),
]);
const model=z.object({events:z.array(movement).max(200)}).strict();
const changeFields={date:day,request:z.uuid(),revision:z.uuid().nullable()};
export const stockChange=z.discriminatedUnion("kind",[
  z.object({...changeFields,kind:z.literal("opening"),qty}).strict(),
  z.object({...changeFields,kind:z.literal("incoming"),qty:qty.min(1)}).strict(),
  z.object({...changeFields,kind:z.literal("void"),target:z.uuid()}).strict(),
]);
type Change=z.infer<typeof stockChange>;
type Movement=z.infer<typeof movement>;
const key=(date:string)=>"dodaci-system/owner-stock-v1/"+date+".json";
const shift=(date:string,n:number)=>new Date(Date.parse(date+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
export class StockError extends Error {
  constructor(message:string,public status:number){super(message);}
}
async function record(date:string){
  const blob=await get(key(date),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!blob)return {events:[] as Movement[],etag:null};
  if(blob.statusCode!==200||!blob.stream||blob.blob.size>50000)throw Error("Stock record unavailable");
  return {...model.parse(await new Response(blob.stream).json()),etag:blob.blob.etag};
}
function state(events:Movement[]){
  const voided=new Set(events.flatMap(e=>e.kind==="void"?[e.target]:[]));
  return {opening:[...events].reverse().find(e=>e.kind==="opening")?.qty??null,
    incoming:events.reduce((sum,e)=>sum+(e.kind==="incoming"&&!voided.has(e.request)?e.qty:0),0),
    revision:events[events.length-1]?.request??null,
    receipts:events.filter(e=>e.kind==="incoming").map(e=>({qty:e.qty,at:e.at,request:e.request,voided:voided.has(e.request)})).reverse()};
}
export async function changeOwnerStock(raw:Change){
  const parsed=stockChange.safeParse(raw);
  if(!parsed.success)throw new StockError("Skontroluj počet kusov.",400);
  const {date,request,kind,revision}=parsed.data;
  if(date!==driverToday())throw new StockError("Deň sa zmenil. Znovu otvor sklad na dnešný deň.",409);
  for(let tries=0;tries<3;tries++){
    const snapshot=await record(date),old=state(snapshot.events);
    const prior=snapshot.events.find(e=>e.request===request);
    if(prior){
      const same=prior.kind==="void"?parsed.data.kind==="void"&&parsed.data.target===prior.target:
        parsed.data.kind===prior.kind&&parsed.data.qty===prior.qty;
      if(!same)throw new StockError("Tento záznam už obsahuje iné údaje. Obnov sklad.",409);
      return old;
    }
    if(old.revision!==revision)throw new StockError("Stav skladu sa medzitým zmenil. Obnov ho a skontroluj údaje.",409);
    if(kind==="incoming"&&old.opening===null)throw new StockError("Najprv zadaj ranný stav skladu.",409);
    if(snapshot.events.length>=200)throw new StockError("Dnešná evidencia dosiahla limit záznamov.",409);
    const change=parsed.data;
    let event:Movement;
    if(change.kind==="void"){
      if(!old.receipts.some(r=>r.request===change.target&&!r.voided))
        throw new StockError("Príjem sa nenašiel alebo bol už zrušený. Obnov sklad.",409);
      event={request,kind:"void",target:change.target,at:Date.now()};
    }else{
      const total=change.qty+old.incoming+(change.kind==="incoming"?old.opening??0:0);
      if(total>limit)throw new StockError("Celkový počet kusov v dnešnej evidencii nesmie presiahnuť milión.",400);
      event={request,kind:change.kind,qty:change.qty,at:Date.now()};
    }
    const events=[...snapshot.events,event];
    try{
      await put(key(date),JSON.stringify({events}),{access:"private",addRandomSuffix:false,allowOverwrite:!!snapshot.etag,
        ...(snapshot.etag?{ifMatch:snapshot.etag}:{}),contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
      return state(events);
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw new StockError("Stav skladu sa medzitým zmenil. Obnov ho a skontroluj údaje.",409);
}
export async function readOwnerStock(date:string){
  if(date!==driverToday())throw new StockError("Sklad zobrazuje dnešný deň.",400);
  const tomorrow=shift(date,1);
  const [inventory,ledger,route,next]=await Promise.all([
    record(date),readOwnerLedger(date,date).catch(()=>null),
    fetchDriverRoute(date).then(p=>routeWithAddons(p)).catch(()=>null),
    fetchDriverRoute(tomorrow).catch(()=>null),
  ]);
  const stock=state(inventory.events),actual=new Map<string,number>(),planned=new Map<string,number>();
  let delivered:number|null=ledger?0:null;
  let free:number|null=ledger?0:null;
  if(ledger){
    for(const doc of ledger.docs){
      const k=normalizeVenue(doc.routeVenue??doc.venue),total=doc.paid+doc.free;
      actual.set(k,(actual.get(k)??0)+total);
      delivered=(delivered??0)+total;free=(free??0)+doc.free;
    }
  }
  if(route){
    for(const s of route.stops){const k=normalizeVenue(s.venue);planned.set(k,(planned.get(k)??0)+s.qty);}
  }
  const plan=route?[...planned.values()].reduce((a,b)=>a+b,0):null;
  const reserved=route&&ledger?[...planned].reduce((sum,[venue,n])=>sum+Math.max(n-(actual.get(venue)??0),0),0):null;
  const physical=stock.opening!==null&&delivered!==null?stock.opening+stock.incoming-delivered:null;
  const issues=ledger?.unresolved.length??null;
  const bounded=ledger?.historyBounded??false;
  const canPromise=physical!==null&&reserved!==null&&issues===0&&!bounded;
  const balance=canPromise?physical-reserved:null;
  const nextPlan=next?next.stops.reduce((a,s)=>a+s.qty,0):null;
  return {date,...stock,delivered,free,physical,plan,closed:route?.closed??null,reserved,issues,bounded,
    available:balance===null?null:Math.max(balance,0),shortage:balance===null?null:Math.max(-balance,0),
    tomorrow,nextPlan,nextShortage:balance===null||nextPlan===null?null:Math.max(nextPlan-Math.max(balance,0),0)};
}
