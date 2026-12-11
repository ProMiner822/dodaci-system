import {BlobPreconditionFailedError,put} from "@vercel/blob";
import {z} from "zod";
import {driverToday,fetchDriverRoute} from "./driver-route";
import {routeWithAddons} from "./driver-addons";
import {readPortalJson} from "./driver-portal";
import {DriverRouteError} from "./driver-route-records";

export const startDate=z.string().regex(/^20\d\d-\d\d-\d\d$/);
const stored=z.object({startedAt:z.number().int().positive(),actor:z.string().min(1).max(30)}).strict();
const key=(date:string)=>"dodaci-system/driver-route-start-v1/"+date+".json";
export async function readRideStartRecord(date:string){
  if(date!==driverToday())return null;
  const raw=await readPortalJson<unknown>(key(date));
  return raw?stored.parse(raw.value):null;
}
export async function readRideStart(date:string){
  return (await readRideStartRecord(date))?.startedAt??null;
}
export async function startRide(date:string,actor:string){
  if(date!==driverToday())throw new DriverRouteError("Začať sa dá iba dnešná jazda.");
  const past=await readRideStart(date);
  if(past!==null)return {startedAt:past};
  const base=await fetchDriverRoute(date);
  if(!base.closed)throw new DriverRouteError("Jazdu môžeš začať po uzávierke o 06:00.");
  const route=await routeWithAddons(base);
  if(!route.stops.length||date!==driverToday())throw new DriverRouteError("Na tento deň nie je jazda na spustenie.");
  const startedAt=Date.now();
  try{
    await put(key(date),JSON.stringify({startedAt,actor}),{
      access:"private",allowOverwrite:false,addRandomSuffix:false,
      contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
    });
  }catch(e){
    if(!(e instanceof BlobPreconditionFailedError))throw e;
    const existing=await readRideStart(date);
    if(existing!==null)return {startedAt:existing};
    throw new DriverRouteError("Začiatok jazdy sa nepodarilo overiť. Obnov rozvoz.");
  }
  return {startedAt};
}
