import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { createHash, createHmac, generateKeyPairSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

export const isDriverUser=(s:string)=>/^[a-z][a-z0-9._-]{1,28}$/.test(s);
export type DriverUser = string;
export type DriverRole = "owner"|"driver";
const portalIssuer="tropic-driver-portal";
export const portalCookie="tropic_driver_session";
export const portalMaxAge=60*60*8;
const enrollMaxAge=24*60*60*1000;
const rateWindow=15*60*1000;
const prefix="dodaci-system/driver-portal-v1/";
const accountSchema=z.object({
  name:z.string().refine(isDriverUser), enrolled:z.boolean(), digest:z.string().optional(), expires:z.number().optional(),
  salt:z.string().optional(), hash:z.string().optional(), version:z.string(),
  started:z.number().default(0), failures:z.number().default(0)
});
type Account=z.infer<typeof accountSchema>;

const indexKey=prefix+"accounts.json";
const indexSchema=z.object({owner:accountSchema.optional(),driver:accountSchema.optional()});
type AccountIndex=z.infer<typeof indexSchema>;
const digest=(s:string)=>createHash("sha256").update(s).digest("base64url");
const nonce=()=>randomBytes(32).toString("base64url");
const same=(a:string,b:string)=>{
  const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);
};
function secret(){
  if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<16)throw Error("Portal disabled");
  return createHmac("sha256",process.env.JWT_SECRET).update(portalIssuer).digest();
}
export async function readPortalJson<T>(path:string):Promise<{value:T;etag:string}|null>{
  const r=await get(path,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!r)return null;
  if(r.statusCode!==200||r.blob.size>35000)throw Error("Portal record unavailable");
  return {value:await new Response(r.stream).json() as T,etag:r.blob.etag};
}
async function write(path:string,value:unknown,etag?:string){
  try{
    await put(path,JSON.stringify(value),{access:"private",allowOverwrite:!!etag,addRandomSuffix:false,
      ...(etag?{ifMatch:etag}:{}),contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
    return true;
  }catch(e){
    if(e instanceof BlobPreconditionFailedError)return false;
    throw e;
  }
}
async function readAccounts(){
  const r=await readPortalJson<unknown>(indexKey);
  return {index:r?indexSchema.parse(r.value):{} as AccountIndex,etag:r?.etag};
}
async function getAccount(name:DriverUser){
  const r=await readAccounts();
  const role=(["owner","driver"] as const).find(v=>r.index[v]?.name===name);
  const a=role?r.index[role]:null;
  return role&&a?{value:a,role,...r}:null;
}
export async function driverReminderAccountVersion(name:string){
  const r=await getAccount(name);
  return r?.value.enrolled?r.value.version:null;
}
const setAccount=(r:{index:AccountIndex;etag?:string},role:DriverRole,value:Account)=>write(indexKey,{...r.index,[role]:value},r.etag);
const derive=(text:string,salt:string)=>new Promise<string>((resolve,reject)=>{
  scrypt(text,Buffer.from(salt,"base64url"),32,{N:32768,r:8,p:3,maxmem:64*1024*1024},
    (error,key)=>error?reject(error):resolve(key.toString("base64url")));
});
export function acceptablePassword(p:string,name:DriverUser){
  return p.length>=14&&p.length<=128&&!p.toLowerCase().includes(name)&&!/^(.)\1+$/u.test(p);
}
export async function createEnrollment(name:DriverUser,role:DriverRole){
  secret();
  if(!isDriverUser(name))return {state:"conflict" as const};
  const r=await readAccounts();
  if(r.index[role]?.enrolled)return {state:"active" as const};
  if(Object.values(r.index).some(a=>a?.name===name)&&r.index[role]?.name!==name)return {state:"conflict" as const};
  const token=nonce();
  const expires=Date.now()+enrollMaxAge;
  const ok=await setAccount(r,role,{name,enrolled:false,digest:digest(token),expires,version:nonce(),started:0,failures:0});
  return ok?{state:"ready" as const,token,expires}:{state:"conflict" as const};
}
export async function enrollmentStates(){
  const r=await readAccounts();
  return (["owner","driver"] as const).map(role=>{
    const a=r.index[role];
    return {name:a?.name??"",role,state:a?.enrolled?"active":a?.expires&&a.expires>Date.now()?"ready":"new"};
  });
}
const invalid={state:"denied" as const};
export async function activate(name:DriverUser,token:string,password:string){
  if(!acceptablePassword(password,name)||!/^[A-Za-z0-9_-]{43}$/.test(token))return invalid;
  const r=await getAccount(name);
  if(!r||r.value.enrolled||!r.value.expires||r.value.expires<Date.now()||!r.value.digest||!same(r.value.digest,digest(token)))return invalid;
  const salt=nonce(),hash=await derive(password,salt),version=nonce();
  const ok=await setAccount(r,r.role,{name,enrolled:true,salt,hash,version,started:0,failures:0});
  return ok?{state:"ok" as const,version}:invalid;
}
export async function driverLogin(name:DriverUser,password:string){
  const r=await getAccount(name);
  const a=r?.value;
  if(!r||!a?.enrolled||!a.salt||!a.hash)return invalid;
  const within=Date.now()-a.started<rateWindow;
  if(within&&a.failures>=6)return {state:"locked" as const};
  const next={...a,started:within?a.started:Date.now(),failures:within?a.failures+1:1};
  if(!await setAccount(r,r.role,next))return invalid;
  if(!same(a.hash,await derive(password,a.salt)))return invalid;
  const current=await getAccount(name);
  if(!current||current.value.version!==a.version)return invalid;
  await setAccount(current,current.role,{...current.value,started:0,failures:0});
  return {state:"ok" as const,version:a.version};
}
export async function changeDriverPassword(name:DriverUser,current:string,next:string,expected:string){
  if(!acceptablePassword(next,name)||current===next)return invalid;
  const login=await driverLogin(name,current);if(login.state!=="ok")return login;
  const r=await getAccount(name);
  if(!r||!r.value.enrolled||r.value.version!==expected||login.version!==expected)return invalid;
  const salt=nonce(),hash=await derive(next,salt),version=nonce();
  const ok=await setAccount(r,r.role,{name,enrolled:true,salt,hash,version,started:0,failures:0});
  return ok?{state:"ok" as const,version}:invalid;
}
export async function portalToken(name:DriverUser,version:string){
  return await new SignJWT({version}).setProtectedHeader({alg:"HS256"})
    .setIssuer(portalIssuer).setAudience(portalIssuer).setSubject(name).setIssuedAt().setExpirationTime("8h").sign(secret());
}
export async function portalSession(token:string|undefined){
  if(!token)return null;
  try{
    const {payload}=await jwtVerify(token,secret(),{issuer:portalIssuer,audience:portalIssuer,algorithms:["HS256"]});
    if(!payload.sub||!isDriverUser(payload.sub)||typeof payload.version!=="string")return null;
    const r=await getAccount(payload.sub);
    if(!r?.value.enrolled||!same(r.value.version,payload.version))return null;
    return {name:payload.sub,role:r.role,version:payload.version};
  }catch{return null;}
}
const dispatchConnectorKey=prefix+"dispatch-connector.json";
const dispatchConnectorSchema=z.object({
  publicKey:z.string().regex(/^[A-Za-z0-9_-]{115,130}$/),
  privateKey:z.string().regex(/^[A-Za-z0-9_-]{160,220}$/)
}).strict();
export async function readDispatchConnector(){
  const r=await readPortalJson<unknown>(dispatchConnectorKey);
  return r?dispatchConnectorSchema.parse(r.value):null;
}
export async function initializeDispatchConnector(){
  const existing=await readDispatchConnector();
  if(existing)return {publicKey:existing.publicKey};
  const {publicKey,privateKey}=generateKeyPairSync("ec",{
    namedCurve:"prime256v1",
    publicKeyEncoding:{type:"spki",format:"der"},
    privateKeyEncoding:{type:"pkcs8",format:"der"}
  });
  const result={publicKey:publicKey.toString("base64url"),privateKey:privateKey.toString("base64url")};
  if(!await write(dispatchConnectorKey,dispatchConnectorSchema.parse(result))){
    const current=await readDispatchConnector();if(!current)throw Error("Connector unavailable");
    return {publicKey:current.publicKey};
  }
  return {publicKey:result.publicKey};
}
