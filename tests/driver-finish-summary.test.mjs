import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {createHash} from "node:crypto";
const date="2026-12-25",venue="Test A";
let stored=null,writes=0,progress="sent",quantity=36;
globalThis.__finishSummary={
 plan:()=>({closed:true,date,stops:[{venue,qty:36}]}),
 records:()=>new Map([[venue,{state:progress,sale:{paid:quantity,free:2}}]]),
 withAddons:(base,records)=>({...base,progress:{[venue]:records.get(venue).state}}),
 legacy:()=>new Map(),read:()=>stored?{value:stored,etag:"test"}:null,
 write:(_key,v)=>{writes++;stored=JSON.parse(v)}
};
const mocks=new Map(Object.entries({
 "@vercel/blob":'export class BlobPreconditionFailedError extends Error{};export const put=async(...a)=>globalThis.__finishSummary.write(...a)',
 "./driver-route":'export const driverToday=()=> "2026-12-25"; export const fetchDriverRoute=async()=>globalThis.__finishSummary.plan()',
 "./driver-addons":'export const routeWithAddons=async(...a)=>globalThis.__finishSummary.withAddons(...a)',
 "./driver-portal":'export const readPortalJson=async()=>globalThis.__finishSummary.read()',
 "./driver-route-records":'export const legacyRideActuals=async()=>globalThis.__finishSummary.legacy();export const routeRecords=async()=>globalThis.__finishSummary.records();export const normalizeVenue=s=>s;export const venueKey=s=>s;export class DriverRouteError extends Error{}'
}));
const hooks=registerHooks({resolve(specifier,context,next){
 if(context.parentURL?.endsWith("/lib/driver-finish.ts")){
  if(mocks.has(specifier))return {url:"data:text/javascript,"+encodeURIComponent(mocks.get(specifier)),shortCircuit:true};
  if(specifier==="./driver-ride-summary")return next(specifier+".ts",context);
 }
 return next(specifier,context);
}});
const {inspectFinish,finishRoute}=await import("../lib/driver-finish.ts");
hooks.deregister();
test("closure keeps prior revision and persistence schema, adds read-only actual quantities",async()=>{
 const snapshot=await inspectFinish(date);
 const expected=createHash("sha256").update(JSON.stringify({date,rows:[{venue,qty:36,state:"sent"}]})).digest("hex");
 assert.equal(snapshot.revision,expected);
 assert.deepEqual(snapshot.quantities,[{venue,actual:{paid:36,free:2,documents:1}}]);
 assert.equal(writes,0);
 const receipt=await finishRoute({date,revision:expected,undelivered:[]},"test");
 assert.deepEqual(receipt.quantities,snapshot.quantities);
 assert.deepEqual(Object.keys(stored).sort(),["actor","completedAt","revision","undelivered"]);
 assert.equal(writes,1);
 assert.equal((await inspectFinish(date)).completed.completedAt,receipt.completedAt);
 assert.equal((await finishRoute({date,revision:expected,undelivered:[]},"test")).completedAt,receipt.completedAt);
 assert.equal(writes,1);
 progress="review";
 await assert.rejects(finishRoute({date,revision:expected,undelivered:[]},"test"));
 assert.equal(writes,1);
});
