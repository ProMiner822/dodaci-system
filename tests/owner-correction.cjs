const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {NextRequest}=require("next/server");
function load(file,deps={}){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8");
 const mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);
 return mod.exports;
}
const date="2026-12-25";
let writes=0,version=0,conflictOnce=false,unavailable=false;
const storage=new Map();
class Precondition extends Error{}
const makeBlob=(value,etag)=>({statusCode:200,stream:new Response(JSON.stringify(value)).body,blob:{size:JSON.stringify(value).length,etag}});
const legacy=[
 {deliveryNumber:"TEST-FREE",date,company:"Fixture A",quantity:0,freeQuantity:10,totalWithVat:0,status:"sent"},
 {deliveryNumber:"VALID",date,company:"Fixture B",quantity:45,freeQuantity:0,totalWithVat:85.5,status:"sent"},
 {deliveryNumber:"LINKED",date,company:"Fixture C",quantity:5,freeQuantity:0,totalWithVat:9.5,status:"sent"},
];
const routeRecord={venue:"Fixture A supplement",supplementOf:"Fixture A",state:"sent",sale:{number:"TEST-PAID",paid:1,free:0,grossCents:190}};
const routes=[{date,key:"fixture-a-supplement",record:routeRecord}];
const blob={
 BlobPreconditionFailedError:Precondition,
 get:async k=>{
   if(k==="dodaci-system/history.json")return makeBlob(legacy,"archive");
   if(unavailable)throw Error("state unavailable");
   const v=storage.get(k);return v?makeBlob(v.value,v.etag):null;
 },
 put:async(k,body,opt)=>{
   assert.match(k,/owner-billing-v1\/2026-12\.json$/);assert.equal(opt.access,"private");
   assert.equal(opt.addRandomSuffix,false);
   const v=storage.get(k);
   if(conflictOnce){conflictOnce=false;throw new Precondition();}
   if(v&&opt.ifMatch!==v.etag||!v&&opt.allowOverwrite)throw new Precondition();
   writes++;storage.set(k,{value:JSON.parse(body),etag:"v"+(++version)});return {};
 }
};
const routeLib={normalizeVenue:x=>x.trim().toLowerCase(),venueKey:x=>x.trim().toLowerCase().replaceAll(" ","-"),ownerRouteRecordRange:async()=>routes,routeState:r=>r.state,
 routeRecords:async()=>new Map(routes.map(x=>[x.key,x.record])),extraQty:()=>0,extraFree:()=>0};
const state=load("lib/driver-owner-doc-state.ts",{"@vercel/blob":blob});
const ledger=load("lib/driver-owner-ledger.ts",{"@vercel/blob":blob,"./driver-route-records":routeLib,"./driver-owner-doc-state":state});
const driverRoute={driverToday:()=>date,fetchDriverRoute:async()=>({closed:true,stops:[],orderCount:0})};
const billing=load("lib/driver-owner-billing.ts",{"@vercel/blob":blob,"./driver-route":driverRoute,"./driver-owner-ledger":ledger,"./driver-route-records":routeLib,"./driver-owner-doc-state":state});
const daily=load("lib/driver-owner-summary.ts",{"@vercel/blob":blob,"./driver-route":driverRoute,"./driver-route-records":routeLib,"./driver-owner-ledger":ledger});
const csv=load("lib/driver-owner-export.ts",{"./driver-route":driverRoute,"./driver-owner-billing":billing});
const route=load("app/api/vodic-fakturacia/route.ts",{"@/lib/driver-portal":{portalCookie:"fixture",portalSession:async v=>v==="owner"||v==="driver"?{role:v}:null},"@/lib/driver-owner-billing":billing,"@/lib/driver-owner-audit":{ownerAuditSnapshot:async()=>({date})},"@/lib/driver-owner-pending":{ownerPendingHandovers:async()=>({rows:[]})}});
const url="https://www.tropikavokado.sk/api/vodic-fakturacia";
const req=(role,body,origin="https://www.tropikavokado.sk")=>new NextRequest(url,{method:"POST",headers:{...(role?{cookie:"fixture="+role}:{}),origin,"content-type":"application/json","sec-fetch-site":"same-origin"},body:JSON.stringify(body)});
const read=async role=>route.GET(new NextRequest(url+"?from="+date+"&to="+date+"&all=1",{headers:role?{cookie:"fixture="+role}:{}}));
(async()=>{
 const all=await billing.readBilling(date,date,true);
 assert.equal(all.docs.length,4);assert.equal(all.noCharge,1);
 const free=all.docs.find(x=>x.number==="TEST-FREE"),paid=all.docs.find(x=>x.number==="TEST-PAID"),linked=all.docs.find(x=>x.number==="LINKED");
 const corr=(d,disp,revision=d.revision)=>({id:d.id,date,revision,disposition:disp,reason:"Synthetic test only",confirmed:true});
 for(const [role,origin,status] of [[null,undefined,401],["driver",undefined,403],["owner","https://example.com",403]]){
   assert.equal((await route.POST(req(role,corr(free,"test"),origin))).status,status);
 }
 assert.equal((await read("driver")).status,403);assert.equal((await read(null)).status,401);
 assert.equal((await route.POST(req("owner",{...corr(free,"test"),confirmed:false}))).status,400);
 assert.equal(writes,0);
 const old=await billing.changeBilling({date,id:linked.id,invoice:"20260001",revision:null});
 assert.ok(old.revision);assert.equal(writes,1);
 await assert.rejects(billing.changeCorrection(corr(linked,"test",old.revision)),e=>e.status===409);
 // Exact owner correction and ETag retry; never changes the signed archive.
 conflictOnce=true;
 const freeResult=await (await route.POST(req("owner",corr(free,"test")))).json();
 assert.equal(freeResult.disposition,"test");assert.equal(freeResult.audit.length,1);
 await assert.rejects(billing.changeCorrection(corr(free,"active")),e=>e.status===409);
 const paidResult=await billing.changeCorrection(corr(paid,"error"));
 assert.equal(paidResult.disposition,"error");
 await assert.rejects(billing.changeBilling({date,id:paid.id,invoice:"20260002",revision:paidResult.revision}),e=>e.status===409);
 assert.equal(writes,3);assert.equal(legacy.length,3);assert.equal(routes.length,1);
 const valid=await ledger.readOwnerLedger(date,date);
 assert.equal(valid.docs.reduce((n,x)=>n+x.paid+x.free,0),50);
 assert.equal(valid.excluded.length,2);
 const summary=await daily.ownerDailySummary(date);
 assert.equal(summary.paid,50);assert.equal(summary.free,0);assert.equal(summary.verifiedNotes,2);
 assert.equal(summary.rows.reduce((n,x)=>n+x.excluded,0),2);
 const exportText=await csv.accountingCsv({from:date,to:date});
 assert.match(exportText,/VALID/);assert.doesNotMatch(exportText,/TEST-FREE|TEST-PAID/);
 const active=await billing.readBilling(date,date);assert.equal(active.docs.length,2);assert.equal(active.excluded,2);
 const visible=await (await read("owner")).json();
 assert.equal(visible.docs.length,4);assert.equal(visible.docs.find(x=>x.number==="TEST-FREE").disposition,"test");
 assert.equal(visible.docs.find(x=>x.number==="LINKED").invoice,"20260001");
 unavailable=true;await assert.rejects(ledger.readOwnerLedger(date,date));unavailable=false;
 const restored=await billing.changeCorrection(corr(free,"active",freeResult.revision));
 assert.equal(restored.audit.length,2);assert.equal(restored.audit[0].disposition,"test");
 assert.equal((await ledger.readOwnerLedger(date,date)).docs.reduce((n,x)=>n+x.paid+x.free,0),60);
 assert.equal(writes,4);
 // Unsigned driver confirmation remains a separate unresolved record, never a financial document.
 const unsigned={venue:"Fixture D",state:"ready",handover:[{id:"sample",delivered:33,free:0,at:1,reason:"No signature",by:"driver"}]};
 routes.push({date,key:"fixture-d",record:unsigned});
 const pending=await daily.ownerDailySummary(date);
 assert.equal(pending.unsignedPieces,33);assert.equal(pending.unsignedStops,1);assert.equal(pending.paid+pending.free,60);
 assert.equal((await ledger.readOwnerLedger(date,date)).unresolved.length,1);
 unsigned.state="sent";unsigned.sale={number:"SIGNED-LATER",paid:33,free:0,grossCents:6270};
 const signed=await daily.ownerDailySummary(date);
 assert.equal(signed.unsignedPieces,0);assert.equal(signed.paid+signed.free,93);
 assert.equal((await ledger.readOwnerLedger(date,date)).unresolved.length,0);
 assert.equal(writes,4);
 console.log("Owner corrections: access, zero-charge & supplemental records, invoice lock, same-state ETag, stale revision, restoration, audit, daily/ledger/CSV totals passed.");
})().catch(err=>{console.error(err);process.exit(1)});
