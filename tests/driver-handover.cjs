const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),z=require("zod");
function load(file,deps={}){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8"),mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);return mod.exports;
}
const date="2026-12-25",venue="Fixture";
let record=null,version=0,writes=0,legacySent=false,conflictOnce=false,activeCalls=0;
class Precondition extends Error{}
class DriverRouteError extends Error{constructor(message,status=409){super(message);this.status=status;}}
const db={DriverRouteError,latestHandover:r=>{const x=r?.handover?.at(-1);return x?.voided?undefined:x;},
  legacyReceipts:async()=>new Set(legacySent?[venue.toLowerCase()]:[]),maxRouteStopQty:100000,normalizeVenue:s=>s.toLowerCase(),routeState:r=>r?.state??"ready",
  writeRouteRecord:async(d,v,r,etag)=>{assert.equal(d,date);assert.equal(v,venue);if(conflictOnce){conflictOnce=false;throw new Precondition();}assert.equal(etag,record?"v"+version:undefined);record=r;version++;writes++;return {etag:"v"+version};}};
const live={liveSelection:z.object({date:z.string(),venue:z.string()}).strict(),snapshotDeliveryTerms:async()=>({name:venue,address:"Fixture",ico:"1",icdph:"",priceWithVat:1.9}),activeStop:async sel=>{activeCalls++;if(sel.venue!==venue)throw new DriverRouteError("unknown",404);return {stop:{customer:venue,separate:false,qty:36},snapshot:record?{value:record,etag:"v"+version}:null}}};
const m=load("lib/driver-handover.ts",{"@vercel/blob":{BlobPreconditionFailedError:Precondition},"./driver-live-note":live,"./driver-route":{driverToday:()=>date},"./driver-quantities":{driverAllowsFree:()=>false},"./driver-route-records":db});
const ride=load("lib/driver-ride-summary.ts");
const id=()=>require("node:crypto").randomUUID(),base={stop:{date,venue},delivered:33,free:0,reason:"Customer unavailable to sign",requestId:id(),expectedId:null,confirmed:true};
(async()=>{
 await assert.rejects(m.recordHandover({...base,confirmed:false},"driver"));
 await assert.rejects(m.recordHandover({...base,free:1},"driver"),e=>e.status===400);
 await assert.rejects(m.recordHandover({...base,stop:{date:"2026-12-24",venue}},"driver"),e=>e.status===400);
 await assert.rejects(m.recordHandover({...base,stop:{date,venue:"Other"}},"driver"),e=>e.status===404);
 assert.equal(writes,0);conflictOnce=true;
 const {handover}=await m.recordHandover(base,"driver");
 assert.equal(writes,1);assert.equal(record.state,"ready");assert.equal(record.sale,undefined);assert.equal(record.handoverTerms.priceWithVat,1.9);assert.equal(handover.delivered,33);
 assert.deepEqual(await m.recordHandover(base,"driver"),{handover});assert.equal(writes,1);
 await assert.rejects(m.recordHandover({...base,delivered:35},"driver"));
 await assert.rejects(m.recordHandover({...base,requestId:id()},"driver"));
 const updated=await m.recordHandover({...base,requestId:id(),expectedId:handover.id,delivered:35},"owner");
 assert.equal(updated.handover.delivered,35);assert.equal(record.handover.length,2);
 const rows=[{venue,qty:36,state:"handover",handover:updated.handover}];
 const summary=ride.summarizeRide(rows,[{venue,actual:null}]);
 assert.equal(summary.physical,0);assert.equal(summary.paid,0);assert.equal(summary.unsigned,35);assert.equal(summary.documents,0);assert.equal(summary.details[0].difference,-1);
 const voided=await m.recordHandover({...base,requestId:id(),expectedId:updated.handover.id,voided:true,delivered:0,reason:"Wrong outlet confirmation"},"owner");
 assert.equal(voided.handover.voided,true);assert.equal(db.latestHandover(record),undefined);assert.equal(record.handover.length,3);
 assert.equal(writes,3);legacySent=true;
 await assert.rejects(m.recordHandover({...base,requestId:id()},"driver"),e=>e.status===409);legacySent=false;
 record={...record,state:"sent"};await assert.rejects(m.recordHandover({...base,requestId:id()},"driver"),e=>e.status===409);
 assert.equal(writes,3);assert.ok(activeCalls>1);
 console.log("Handover: exact route, confirmation, counts, no signed quantity, ETag retry, idempotency, revision, cancel audit, sent lock passed.");
})().catch(err=>{console.error(err);process.exit(1)});
