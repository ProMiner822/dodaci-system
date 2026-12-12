import { createPrivateKey, sign } from "node:crypto";
import { z } from "zod";
import { movedCubicon } from "./driver-quantities";
import { getCompanies } from "./storage";
import { readDispatchConnector } from "./driver-portal";

const origin="https://objednavky.tropikavokado.sk";
const path="/api/driver-dispatch";
const routeShape=z.object({
  date:z.string(),
  closed:z.boolean(),
  cutoff:z.literal("06:00"),
  orderCount:z.number().int().min(0).optional(),
  stops:z.array(z.object({venue:z.string().min(1).max(100),qty:z.number().int().min(1).max(200000),orderWriteoff:z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),movedDelivery:z.literal(true).optional()})).max(100),
}).strict();
const tz="Europe/Bratislava";
export const driverToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:tz}).format(new Date());
export function driverDate(date:string){
  const today=driverToday();
  const max=new Date(Date.parse(today+"T00:00:00Z")+14*86400000).toISOString().slice(0,10);
  return /^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date&&date>=today&&date<=max;
}
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{Diacritic}/gu,"").trim().toLowerCase().replace(/\s+/gu," ");
export async function fetchDriverRoute(date:string, request=fetch, companies=getCompanies, readConnector=readDispatchConnector) {
  if(!driverDate(date))throw Error("Invalid driver date");
  const connector=await readConnector();
  if(!connector)throw Error("Driver order link missing");
  const privateKey=createPrivateKey({key:Buffer.from(connector.privateKey,"base64url"),type:"pkcs8",format:"der"});
  const stamp=String(Math.floor(Date.now()/1000));
  const url=origin+path+"?date="+encodeURIComponent(date),signal=AbortSignal.timeout(8500);
  const read=(shape:"v2"|"v3")=>{
    const version=shape==="v3"?"v3":"v1";
    const signature=sign("sha256",Buffer.from(version+"\nGET\n"+path+"\n"+date+"\n"+stamp),{key:privateKey,dsaEncoding:"ieee-p1363"}).toString("hex");
    return request(url,{headers:{"x-tropic-driver-timestamp":stamp,"x-tropic-driver-signature":signature,"x-tropic-driver-shape":shape},redirect:"error",cache:"no-store",signal});
  };
  let r=await read("v3");
  // An older order connector does not recognize the v3 signature. Fall back
  // only on that compatibility response; both requests are read-only.
  if(r.status===404)r=await read("v2");
  if(!r.ok)throw Error("Driver order source unavailable");
  const result=routeShape.parse(await r.json());
  if(result.date!==date)throw Error("Wrong driver date");
  if(result.stops.some(s=>s.movedDelivery&&(s.venue!==movedCubicon||date!=="2026-12-12"||s.qty!==10||s.orderWriteoff!==9)))throw Error("Invalid moved delivery");
  const registry=result.stops.length?await companies():[];
  const byName=new Map<string,string>();
  for(const company of registry){
    if(typeof company.name==="string"&&typeof company.address==="string"){
      const k=normalize(company.name),newAddress=company.address.trim().slice(0,180);
      if(!byName.has(k))byName.set(k,newAddress);
      else if(byName.get(k)!==newAddress)byName.set(k,"");
    }
  }
  return {...result,stops:result.stops.map(s=>({venue:s.venue,address:byName.get(normalize(s.movedDelivery?"EDOKIN Cubicon":s.venue))??"",qty:s.qty,...(s.movedDelivery?{movedDelivery:true as const}:{}),...(s.orderWriteoff===undefined?{}:{orderWriteoff:s.orderWriteoff})}))};
}
