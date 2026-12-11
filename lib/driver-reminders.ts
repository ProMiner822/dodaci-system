import {createHash,timingSafeEqual} from "node:crypto";
import {BlobPreconditionFailedError,put} from "@vercel/blob";
import {sendNotification} from "web-push";
import {z} from "zod";
import {driverToday} from "./driver-route";
import {readRideStartRecord} from "./driver-start";
import {inspectFinish} from "./driver-finish";
import {driverReminderAccountVersion,readPortalJson} from "./driver-portal";
import {isDriverPushEndpoint,missingDeliveryNotes,reminderHour} from "./driver-reminder-policy";

const publicKey=z.string().regex(/^[A-Za-z0-9_-]{87}$/);
const privateKey=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const prefix="dodaci-system/driver-reminders-v1/";
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
const subKey=(account:string)=>prefix+"subscriptions/"+hash(account)+".json";
export const pushSubscription=z.object({
  endpoint:z.string().max(2000).refine(isDriverPushEndpoint),
  keys:z.object({p256dh:publicKey,auth:z.string().regex(/^[A-Za-z0-9_-]{22}$/)}).strict()
}).strict();
const stored=z.object({subscription:pushSubscription.nullable(),version:z.string()}).strict();

export function reminderConfig(){
  const p=publicKey.safeParse(process.env.TROPIK_PUSH_PUBLIC_KEY);
  const k=privateKey.safeParse(process.env.TROPIK_PUSH_PRIVATE_KEY);
  const secret=process.env.TROPIK_REMINDER_SECRET??process.env.CRON_SECRET;
  return p.success&&k.success&&secret&&secret.length>=32?{publicKey:p.data,privateKey:k.data,secret}:null;
}
export function schedulerAuthorized(header:string|null,secret:string){
  return timingSafeEqual(Buffer.from(hash(header??""),"hex"),Buffer.from(hash("Bearer "+secret),"hex"));
}
async function readSubscription(name:string){
  const r=await readPortalJson<unknown>(subKey(name));
  return r?{value:stored.parse(r.value),etag:r.etag}:null;
}
export async function activeReminderEndpoint(name:string,version:string){
  const curr=await readSubscription(name);
  return curr?.value.version===version?curr.value.subscription?.endpoint??null:null;
}
export async function saveReminderSubscription(name:string,version:string,value:z.infer<typeof pushSubscription>|null,onlyIfEndpoint?:string){
  const path=subKey(name);
  for(let i=0;i<3;i++){
    const r=await readSubscription(name);
    if(onlyIfEndpoint&&r?.value.subscription?.endpoint!==onlyIfEndpoint)return;
    try{
      await put(path,JSON.stringify({subscription:value,version}),{
        access:"private",allowOverwrite:!!r,addRandomSuffix:false,...(r?{ifMatch:r.etag}:{}),
        contentType:"application/json",abortSignal:AbortSignal.timeout(6000),
      });
      return;
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw Error("Subscription update conflict");
}

// A test is scoped to the calling account and the device it currently has enabled.
export async function sendDriverTestReminder(
  config:NonNullable<ReturnType<typeof reminderConfig>>,name:string,version:string,endpoint:string,now=Date.now(),
){
  const record=await readSubscription(name);
  const subscription=record?.value.version===version?record.value.subscription:null;
  if(!subscription||subscription.endpoint!==endpoint)return "no-opt-in";
  const claim=prefix+"test/"+new Date(now).toISOString().slice(0,10)+"-"+hash(name)+".json";
  try{
    await put(claim,"{}",{access:"private",allowOverwrite:false,addRandomSuffix:false,
      contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
  }catch(e){
    if(e instanceof BlobPreconditionFailedError)return "already-tested";
    throw e;
  }
  if(await activeReminderEndpoint(name,version)!==endpoint)return "no-opt-in";
  try{
    await sendNotification(subscription,JSON.stringify({kind:"driver-test"}),{
      TTL:90,urgency:"high",topic:"tropik-driver-test",timeout:6000,
      vapidDetails:{subject:"https://www.tropikavokado.sk/vodic",publicKey:config.publicKey,privateKey:config.privateKey}
    });
    return "accepted";
  }catch(e){
    const status=(e as {statusCode?:number}|null)?.statusCode;
    if(status===404||status===410)return "expired-device";
    throw Error("Test driver notification unavailable");
  }
}

export async function sendHourlyDriverReminder(config:NonNullable<ReturnType<typeof reminderConfig>>,now=new Date()){
  const hour=reminderHour(now);
  if(hour===null)return "outside-hours";
  const date=driverToday(),ride=await readRideStartRecord(date);
  if(!ride)return "no-ride";
  const version=await driverReminderAccountVersion(ride.actor);
  const record=version?await readSubscription(ride.actor):null;
  const subscription=record?.value.version===version?record?.value.subscription:null;
  if(!version||!subscription)return "no-opt-in";
  const route=await inspectFinish(date);
  if(route.completed||!missingDeliveryNotes(route.rows))return "no-missing";
  const claim=prefix+"hourly/"+date+"-"+hour+"-"+hash(ride.actor)+".json";
  try{
    await put(claim,"{}",{access:"private",allowOverwrite:false,addRandomSuffix:false,
      contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
  }catch(e){
    if(e instanceof BlobPreconditionFailedError)return "already-checked";
    throw e;
  }
  try{
    // Do not disclose customer names, quantities or addresses on lock screens.
    // Recheck because the last note can finish while the hourly claim is written.
    const current=await inspectFinish(date);
    if(current.completed||!missingDeliveryNotes(current.rows))return "no-missing";
    if(await activeReminderEndpoint(ride.actor,version)!==subscription.endpoint)return "no-opt-in";
    await sendNotification(subscription,JSON.stringify({kind:"driver-documents",date}),{
      TTL:300,urgency:"normal",topic:"tropik-driver-documents",timeout:6000,
      vapidDetails:{subject:"https://www.tropikavokado.sk/vodic",publicKey:config.publicKey,privateKey:config.privateKey}
    });
    return "accepted";
  }catch(e){
    const status=(e as {statusCode?:number}|null)?.statusCode;
    if(status===404||status===410){
      await saveReminderSubscription(ride.actor,version,null,subscription.endpoint);
      return "expired-device";
    }
    throw Error("Driver notification unavailable");
  }
}
