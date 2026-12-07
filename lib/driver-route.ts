import { createPrivateKey, sign } from "node:crypto";
import { z } from "zod";
import { getCompanies } from "./storage";
import { readDispatchConnector } from "./driver-portal";

const origin="https://objednavky.tropikavokado.sk";
const path="/api/driver-dispatch";
const routeShape=z.object({
  date:z.string(),
  closed:z.boolean(),
  cutoff:z.literal("06:00"),
  orderCount:z.number().int().min(0).optional(),
  stops:z.array(z.object({venue:z.string().min(1).max(100),qty:z.number().int().min(1).max(200000)})).max(100),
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
  const signature=sign("sha256",Buffer.from("v1\nGET\n"+path+"\n"+date+"\n"+stamp),{key:privateKey,dsaEncoding:"ieee-p1363"}).toString("hex");
  const url=origin+path+"?date="+encodeURIComponent(date);
  const r=await request(url,{headers:{"x-tropic-driver-timestamp":stamp,"x-tropic-driver-signature":signature,"x-tropic-driver-shape":"v2"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8500)});
  if(!r.ok)throw Error("Driver order source unavailable");
  const result=routeShape.parse(await r.json());
  if(result.date!==date)throw Error("Wrong driver date");
  const registry=result.stops.length?await companies():[];
  const byName=new Map<string,string>();
  for(const company of registry){
    if(typeof company.name==="string"&&typeof company.address==="string"){
      const k=normalize(company.name),newAddress=company.address.trim().slice(0,180);
      if(!byName.has(k))byName.set(k,newAddress);
      else if(byName.get(k)!==newAddress)byName.set(k,"");
    }
  }
  return {...result,stops:result.stops.map(s=>({venue:s.venue,address:byName.get(normalize(s.venue))??"",qty:s.qty}))};
}
