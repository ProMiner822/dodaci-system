import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
const when=new Date("2026-12-11T12:00:00Z");
const endpoint="https://web.push.apple.com/test";
let ride,notes,enabled,checks,claims,sends,accountLookup;
globalThis.__reminderTest={
  ride:()=>ride,
  inspect:()=>{checks++;return {completed:null,rows:notes.map(state=>({state}))};},
  lookup:(name)=>{accountLookup.push(name);return "v1";},
  read:()=>enabled?{value:{version:"v1",subscription:{endpoint,keys:{auth:"A".repeat(22),p256dh:"A".repeat(87)}}},etag:"abc"}:null,
  claim:(key)=>{if(claims.has(key))return false;claims.add(key);return true;},
  send:(s,p)=>{sends.push([s.endpoint,JSON.parse(p)]);},
};
const mocks=new Map(Object.entries({
  "@vercel/blob": 'export class BlobPreconditionFailedError extends Error{};export async function put(k){if(!globalThis.__reminderTest.claim(k))throw new BlobPreconditionFailedError()}',
  "web-push": 'export const sendNotification=async(...a)=>globalThis.__reminderTest.send(...a)',
  "./driver-route": 'export const driverToday=()=> "2026-12-11"',
  "./driver-start": 'export async function readRideStartRecord(){return globalThis.__reminderTest.ride()}',
  "./driver-finish": 'export async function inspectFinish(){return globalThis.__reminderTest.inspect()}',
  "./driver-portal": 'export async function driverReminderAccountVersion(n){return globalThis.__reminderTest.lookup(n)};export async function readPortalJson(){return globalThis.__reminderTest.read()}',
}));
const hooks=registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.endsWith("/lib/driver-reminders.ts")){
    if(mocks.has(specifier))return {url:"data:text/javascript,"+encodeURIComponent(mocks.get(specifier)),shortCircuit:true};
    if(specifier==="./driver-reminder-policy")return next(specifier+".ts",context);
  }
  return next(specifier,context);
}});
const {sendHourlyDriverReminder,sendDriverTestReminder,schedulerAuthorized}=await import("../lib/driver-reminders.ts");
hooks.deregister();
const cfg={publicKey:"x",privateKey:"y",secret:"fake-test-only"};
test("requires bearer secret",()=>{
  assert.equal(schedulerAuthorized(null,cfg.secret),false);
  assert.equal(schedulerAuthorized("Bearer wrong",cfg.secret),false);
  assert.equal(schedulerAuthorized("Bearer "+cfg.secret,cfg.secret),true);
});
test("same hour does not repeat, next hour repeats only while notes are missing",async()=>{
  ride={actor:"driver-a"};notes=["sent","missing"];enabled=true;checks=0;claims=new Set();sends=[];accountLookup=[];
  assert.equal(await sendHourlyDriverReminder(cfg,when),"accepted");
  assert.equal(await sendHourlyDriverReminder(cfg,when),"already-checked");
  assert.equal(await sendHourlyDriverReminder(cfg,new Date("2026-12-11T13:00:00Z")),"accepted");
  notes=["sent","sent"];
  assert.equal(await sendHourlyDriverReminder(cfg,new Date("2026-12-11T14:00:00Z")),"no-missing");
  assert.equal(sends.length,2);
  assert.ok(accountLookup.every(name=>name==="driver-a"));
  assert.deepEqual(sends[0],[endpoint,{kind:"driver-documents",date:"2026-12-11"}]);
  assert.ok(checks>=4);
});
test("no start or no device opt-in never contacts the push provider",async()=>{
  ride=null;notes=["missing"];enabled=true;claims=new Set();sends=[];
  assert.equal(await sendHourlyDriverReminder(cfg,when),"no-ride");
  ride={actor:"driver-a"};enabled=false;
  assert.equal(await sendHourlyDriverReminder(cfg,when),"no-opt-in");
  assert.equal(sends.length,0);
});

test("test only reaches the matching opted-in device once, without reading the route",async()=>{
  ride=null; enabled=true; checks=0; claims=new Set(); sends=[];
  assert.equal(await sendDriverTestReminder(cfg,"owner","v1","https://web.push.apple.com/other",+when),"no-opt-in");
  assert.equal(await sendDriverTestReminder(cfg,"owner","v2",endpoint,+when),"no-opt-in");
  assert.equal(await sendDriverTestReminder(cfg,"owner","v1",endpoint,+when),"accepted");
  assert.equal(await sendDriverTestReminder(cfg,"owner","v1",endpoint,+when),"already-tested");
  assert.equal(checks,0);
  assert.deepEqual(sends,[[endpoint,{kind:"driver-test"}]]);
});
