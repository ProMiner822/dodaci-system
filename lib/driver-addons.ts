import { BlobPreconditionFailedError } from "@vercel/blob";
import { z } from "zod";
import { driverToday, fetchDriverRoute } from "./driver-route";
import { driverAllowsFree } from "./driver-quantities";
import { getCompanies } from "./storage";
import type { Company } from "./types";
import { DriverRouteError, extraQty, extraFree, legacyReceipts, maxAddition, maxRouteStopQty, normalizeVenue,
  readRouteRecord, routeRecords, routeState, latestHandover, supplementalCubicon, supplementalCubiconBase, venueKey, writeRouteRecord, type RouteProgress, type HandoverEvent } from "./driver-route-records";

export const addonFields={
  date:z.string().regex(/^20\d\d-\d\d-\d\d$/), venue:z.string().trim().min(1).max(100),
  qty:z.number().int().min(1).max(maxAddition), requestId:z.uuid(), free:z.number().int().min(0).max(maxAddition).optional(),
};
const addSchema=z.object(addonFields);
function roster(companies:Company[]){
  const matches=new Map<string,Company|null>();
  for(const company of companies){
    if(typeof company.name!=="string"||!company.name.trim()||company.name.trim().length>100)continue;
    const k=normalizeVenue(company.name);
    matches.set(k,matches.has(k)?null:company);
  }
  return matches;
}
const dayHint="Doobjednávky sa pridávajú do dnešného rozvozu po 06:00.";
function validAddress(c:Company|null|undefined): c is Company{
  return !!c&&typeof c.address==="string"&&c.address.trim().length>0;
}

type Plan=Awaited<ReturnType<typeof fetchDriverRoute>>;
export async function routeWithAddons(plan:Plan,knownRecords?:Awaited<ReturnType<typeof routeRecords>>){
  type Stop=Plan["stops"][number]&{extraQty?:number;extraFree?:number;handover?:HandoverEvent};
  const progress:Record<string,RouteProgress>=Object.create(null);
  if(!plan.closed||plan.date!==driverToday())return {...plan,progress};
  const records=knownRecords??await routeRecords(plan.date);
  let additionsCount=0;
  const entries=new Map<string,Stop>();
  for(const stop of plan.stops){
    const k=venueKey(stop.venue), record=records.get(k);
    if(entries.has(k))throw Error("Ambiguous route");
    const extra=extraQty(record);
    entries.set(k,{...stop,qty:stop.qty+extra,extraQty:extra,extraFree:extraFree(record)});
  }
  for(const [k,record] of records){
    additionsCount+=record.additions?.length??0;
    if(!entries.has(k)&&record.venue&&extraQty(record)>0)
      entries.set(k,{venue:record.venue,address:record.address??"",qty:extraQty(record),extraQty:extraQty(record),extraFree:extraFree(record)});
    const stop=entries.get(k),state=routeState(record);
    if(stop&&state!=="ready")progress[stop.venue]=state;
    if(stop&&state!=="sent"&&latestHandover(record))stop.handover=latestHandover(record);
  }
  return {...plan,stops:[...entries.values()],progress,
    ...(plan.orderCount===undefined?{}:{orderCount:plan.orderCount+additionsCount})};
}

export async function addonChoices(date:string,allowSupplement=false){
  if(date!==driverToday())throw new DriverRouteError(dayHint);
  const [route,companies,manual]=await Promise.all([fetchDriverRoute(date),getCompanies(),legacyReceipts(date)]);
  if(!route.closed)throw new DriverRouteError(dayHint);
  const records=await routeRecords(date);
  const ordered=new Map(route.stops.map(s=>[normalizeVenue(s.venue),s.venue]));
  const rosterByName=roster(companies);
  const venues=[...rosterByName].flatMap(([k,c])=>{
    if(!validAddress(c)||manual.has(k)||routeState(records.get(venueKey(c.name)))!=="ready"||latestHandover(records.get(venueKey(c.name))))return [];
    return [ordered.get(k)??c.name.trim()];
  });
  const second=records.get(venueKey(supplementalCubicon));
  if(allowSupplement&&!rosterByName.has(normalizeVenue(supplementalCubicon))&&
      !ordered.has(normalizeVenue(supplementalCubicon))&&validAddress(rosterByName.get(normalizeVenue(supplementalCubiconBase)))&&
      (routeState(records.get(venueKey(supplementalCubiconBase)))==="sent"||manual.has(normalizeVenue(supplementalCubiconBase)))&&
      (!second||second.supplementOf===supplementalCubiconBase)&&routeState(second)==="ready"&&!latestHandover(second))
    venues.push(supplementalCubicon);
  return venues.sort((a,b)=>a.localeCompare(b,"sk"));
}
export async function appendAddon(raw:z.infer<typeof addSchema>,actor:string,allowSupplement=false){
  const {date,venue,qty,requestId,free=0}=addSchema.parse(raw);
  if(date!==driverToday())throw new DriverRouteError(dayHint);
  const [plan,companies,manual]=await Promise.all([fetchDriverRoute(date),getCompanies(),legacyReceipts(date)]);
  if(!plan.closed)throw new DriverRouteError(dayHint);
  const k=normalizeVenue(venue),isSupplement=k===normalizeVenue(supplementalCubicon);
  if(isSupplement&&(!allowSupplement||venue!==supplementalCubicon))
    throw new DriverRouteError("Samostatnú dodávku môže pridať len správca.",403);
  const directory=roster(companies);
  const cubiconKey=normalizeVenue(supplementalCubiconBase);
  const company=directory.get(isSupplement?cubiconKey:k);
  if(!validAddress(company))throw new DriverRouteError("Vyber prevádzku s adresou z adresára.",400);
  const stops=plan.stops.filter(s=>normalizeVenue(s.venue)===k);
  if(stops.length>1||(isSupplement&&(stops.length>0||directory.has(k))))
    throw new DriverRouteError("Prevádzka je v rozvoze nejednoznačná. Ozvi sa správcovi.");
  if(isSupplement&&!manual.has(cubiconKey)&&routeState((await readRouteRecord(date,supplementalCubiconBase))?.value)!=="sent")
    throw new DriverRouteError("Ďalšiu dodávku pridaj až po odoslaní prvého dokladu.");
  const stop=stops[0],name=isSupplement?supplementalCubicon:stop?.venue??company.name.trim(),base=stop?.qty??0;
  if(free>qty||(free>0&&!driverAllowsFree(name)))
    throw new DriverRouteError("Grátis môže byť len časť pridaných kusov a iba pre povolenú prevádzku.",400);
  for(let i=0;i<5;i++){
    const snapshot=await readRouteRecord(date,name), record=snapshot?.value;
    if(isSupplement&&record&&record.supplementOf!==supplementalCubiconBase)
      throw new DriverRouteError("Ďalšia dodávka už má iný typ záznamu. Počet sa nezmenil.");
    const prior=record?.additions?.find(a=>a.id===requestId);
    if(prior){
      if(prior.qty!==qty||(prior.free??0)!==free||prior.by!==actor)throw new DriverRouteError("Táto doobjednávka už bola spracovaná s inými údajmi.");
      return {venue:name,added:qty,addedFree:free,total:base+extraQty(record)};
    }
    if(manual.has(k)||routeState(record)!=="ready"||latestHandover(record))
      throw new DriverRouteError("Pri tejto zastávke sa už dodací list odosiela alebo je vybavený. Počet sa nezmenil.");
    if((record?.additions?.length??0)>=100||base+extraQty(record)+qty>maxRouteStopQty)
      throw new DriverRouteError("Pre túto zastávku je dosiahnutý limit kusov alebo doobjednávok.",400);
    const now=Date.now();
    try{
      await writeRouteRecord(date,name,{
        state:"ready",created:record?.created??now,venue:name,address:company.address.trim().slice(0,180),
        ...(isSupplement?{supplementOf:supplementalCubiconBase}:{}),
        ...(record?.handover?{handover:record.handover}:{}),...(record?.handoverTerms?{handoverTerms:record.handoverTerms}:{}),
        additions:[...(record?.additions??[]),{id:requestId,qty,free,at:now,by:actor}],
      },snapshot?.etag);
      return {venue:name,added:qty,addedFree:free,total:base+extraQty(record)+qty};
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw new DriverRouteError("Rozvoz sa práve zmenil. Skús uložiť tú istú doobjednávku ešte raz.");
}
