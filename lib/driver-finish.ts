import {createHash} from "node:crypto";
import {BlobPreconditionFailedError,put} from "@vercel/blob";
import {z} from "zod";
import {driverToday,fetchDriverRoute} from "./driver-route";
import {routeWithAddons} from "./driver-addons";
import {readPortalJson} from "./driver-portal";
import {DriverRouteError,legacyRideActuals,normalizeVenue,routeRecords,venueKey} from "./driver-route-records";
import {actualForStop,type RideRow} from "./driver-ride-summary";

const dateField=z.string().regex(/^20\d\d-\d\d-\d\d$/);
const revision=z.string().regex(/^[a-f0-9]{64}$/);
const missed=z.array(z.string().min(1).max(100)).max(200);
export const finishFields={date:dateField,revision,undelivered:missed};
const finishSchema=z.object(finishFields).strict();
const stored=z.object({revision,undelivered:missed,completedAt:z.number().int().positive(),actor:z.string().min(1).max(30)});
const key=(date:string)=>"dodaci-system/driver-route-close-v1/"+date+".json";
const readClose=async(date:string)=>{
  const raw=await readPortalJson<unknown>(key(date));
  return raw?{value:stored.parse(raw.value),etag:raw.etag}:null;
};
const changed="Trasa alebo stav dokladov sa zmenili. Obnov kontrolu a skús to znova.";

async function verified(date:string){
  if(date!==driverToday())throw new DriverRouteError("Ukončiť sa dá iba dnešná jazda.");
  const [base,legacy]=await Promise.all([fetchDriverRoute(date),legacyRideActuals(date)]);
  if(!base.closed)throw new DriverRouteError("Kontrola jazdy je dostupná po uzávierke o 06:00.");
  const records=await routeRecords(date);
  const plan=await routeWithAddons(base,records);
  const rows:RideRow[]=plan.stops.map(s=>{
    const event=records.get(venueKey(s.venue))?.handover?.at(-1),handover=event?.voided?undefined:event;
    const state=Object.hasOwn(plan.progress,s.venue)?plan.progress[s.venue]:(legacy.has(normalizeVenue(s.venue))?"sent":handover?"handover":"missing");
    return {venue:s.venue,qty:s.qty,state,...(state==="handover"&&handover?{handover}:{})};
  });
  const sorted=[...rows].sort((a,b)=>a.venue<b.venue?-1:a.venue>b.venue?1:0);
  const rev=createHash("sha256").update(JSON.stringify({date,rows:sorted})).digest("hex");
  const quantities=rows.map(row=>({venue:row.venue,actual:actualForStop(row.state,records.get(venueKey(row.venue)),legacy.get(normalizeVenue(row.venue)))}));
  return {rows,revision:rev,quantities};
}
function receipt(value:z.infer<typeof stored>){
  return {completedAt:value.completedAt,undelivered:value.undelivered};
}
export async function inspectFinish(date:string){
  const [route,previous]=await Promise.all([verified(date),readClose(date)]);
  const matching=previous?.value.revision===route.revision;
  return {...route,completed:matching&&previous?receipt(previous.value):null,changed:!!previous&&!matching};
}
export async function finishRoute(raw:z.infer<typeof finishSchema>,actor:string){
  const {date,revision:expected,undelivered}=finishSchema.parse(raw);
  const [route,previous]=await Promise.all([verified(date),readClose(date)]);
  if(route.revision!==expected||date!==driverToday())throw new DriverRouteError(changed);
  if(previous?.value.revision===expected)return {...receipt(previous.value),quantities:route.quantities};
  if(!route.rows.length)throw new DriverRouteError("Dnes nie je žiadna zastávka na ukončenie.");
  if(route.rows.some(r=>r.state==="sending"||r.state==="review"))
    throw new DriverRouteError("Najprv over stav dodacích listov, ktoré sa odosielajú alebo treba skontrolovať.");
  const required=new Set(route.rows.filter(r=>r.state==="missing").map(r=>r.venue));
  const supplied=new Set(undelivered);
  if(supplied.size!==undelivered.length||required.size!==supplied.size||[...supplied].some(v=>!required.has(v)))
    throw new DriverRouteError("Pri každej chýbajúcej zastávke dokonči doklad, potvrď reálne odovzdanie alebo označ nedoručenie.");
  const value={revision:expected,undelivered:[...supplied],completedAt:Date.now(),actor};
  try{
    await put(key(date),JSON.stringify(value),{
      access:"private",allowOverwrite:!!previous,addRandomSuffix:false,...(previous?{ifMatch:previous.etag}:{}),
      contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
    });
  }catch(e){
    if(!(e instanceof BlobPreconditionFailedError))throw e;
    const updated=await readClose(date);
    if(updated?.value.revision===expected)return {...receipt(updated.value),quantities:route.quantities};
    throw new DriverRouteError(changed);
  }
  return {...receipt(value),quantities:route.quantities};
}
