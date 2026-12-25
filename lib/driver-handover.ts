import {BlobPreconditionFailedError} from "@vercel/blob";
import {z} from "zod";
import {activeStop,liveSelection,snapshotDeliveryTerms} from "./driver-live-note";
import {driverToday} from "./driver-route";
import {driverAllowsFree} from "./driver-quantities";
import {DriverRouteError,latestHandover,legacyReceipts,maxRouteStopQty,normalizeVenue,routeState,writeRouteRecord} from "./driver-route-records";

export const handoverFields={stop:liveSelection,delivered:z.number().int().min(0).max(maxRouteStopQty),voided:z.literal(true).optional(),
  free:z.number().int().min(0).max(maxRouteStopQty),reason:z.string().trim().min(3).max(240).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)),
  requestId:z.uuid(),expectedId:z.uuid().nullable(),confirmed:z.literal(true)};
const input=z.object(handoverFields).strict();
export async function recordHandover(raw:z.infer<typeof input>,actor:string){
  const b=input.parse(raw);
  if(b.stop.date!==driverToday())throw new DriverRouteError("Doručenie môžeš potvrdiť iba v deň rozvozu.",400);
  if((b.voided?b.delivered!==0||b.free!==0:b.delivered<1)||b.free>b.delivered||(b.free&&!driverAllowsFree(b.stop.venue)))throw new DriverRouteError("Skontroluj počet kusov grátis.",400);
  for(let i=0;i<4;i++){
    const {stop,snapshot}=await activeStop(b.stop),record=snapshot?.value;
    if(routeState(record)!=="ready"||(!stop.separate&&(await legacyReceipts(b.stop.date)).has(normalizeVenue(stop.customer))))
      throw new DriverRouteError("Dodací list už je odoslaný alebo sa odosiela. Stav sa nezmenil.",409);
    const prev=latestHandover(record);
    const prior=record?.handover?.find(v=>v.id===b.requestId);
    if(prior){
      if(prior!==record?.handover?.at(-1)||prior.voided!==b.voided||prior.delivered!==b.delivered||prior.free!==b.free||prior.reason!==b.reason||prior.by!==actor)
        throw new DriverRouteError("Potvrdenie sa medzitým zmenilo. Obnov rozvoz.",409);
      return {handover:prior};
    }
    if((prev?.id??null)!==b.expectedId||b.voided&&!prev)throw new DriverRouteError("Potvrdenie sa medzitým zmenilo. Obnov rozvoz.",409);
    if((record?.handover?.length??0)>=20)throw new DriverRouteError("Dosiahnutý limit opráv. Ozvi sa správcovi.",409);
    const terms=(prev||b.voided?record?.handoverTerms:undefined)??(!b.voided?await snapshotDeliveryTerms(stop.customer,b.stop.date,stop.separate):undefined);
    const handover={id:b.requestId,delivered:b.delivered,free:b.free,...(b.voided?{voided:true as const}:{}),reason:b.reason,at:Date.now(),by:actor};
    if(b.stop.date!==driverToday())throw new DriverRouteError("Dátum rozvozu sa zmenil.",409);
    try{
      // Atomic with the signed-note claim. Never generates a PDF or sends mail.
      const {handoverTerms:_priorTerms,...oldRecord}=record??{};
      await writeRouteRecord(b.stop.date,b.stop.venue,{...oldRecord,state:"ready",created:record?.created??Date.now(),
        venue:b.stop.venue,...(terms?{handoverTerms:terms}:{}),handover:[...(record?.handover??[]),handover]},snapshot?.etag);
      return {handover};
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw new DriverRouteError("Potvrdenie sa nepodarilo overiť. Obnov rozvoz.",409);
}
