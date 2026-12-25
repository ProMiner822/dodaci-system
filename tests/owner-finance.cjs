const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const path=require("node:path");
const {NextRequest}=require("next/server");
function load(file,deps={}){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8");
 const mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);
 return mod.exports;
}
const constants=load("lib/constants.ts");
const finance=load("lib/driver-owner-finance.ts",{"./constants":constants});
const normalizeVenue=s=>s.trim().toLowerCase();
const docs=[
 {id:"1",paid:320,free:0,grossCents:59200,venue:"Outlet A",date:"2026-12-12"},
 {id:"2",paid:1,free:9,grossCents:190,venue:"Cubicon",date:"2026-12-12"},
 {id:"3",paid:10,free:0,grossCents:1950,venue:"Cubicon",date:"2026-12-13"},
 {id:"4",paid:0,free:2,grossCents:0,venue:"Cubicon",date:"2026-12-10"},
 {id:"5",paid:20,free:0,grossCents:3700,venue:"Outlet A",date:"2026-12-05"}
];
const ledger={docs,unresolved:[{venue:"Cubicon",date:"2026-12-11"}],historyBounded:false};
let ledgerCalls=0;
const period=load("lib/driver-owner-period.ts",{
 "./driver-owner-finance":finance,"./driver-route":{driverToday:()=>"2026-12-14"},
 "./driver-route-records":{normalizeVenue},"./driver-owner-ledger":{readOwnerLedger:async()=>{ledgerCalls++;return ledger;}},
});
const route=load("app/api/vodic-obdobie/route.ts",{
 "@/lib/driver-portal":{portalCookie:"fixture",portalSession:async v=>v==="owner"||v==="driver"?{role:v}:null},
 "@/lib/driver-owner-period":period
});
const req=(role,from,kind="week")=>new NextRequest("https://www.tropikavokado.sk/api/vodic-obdobie?kind="+kind+"&date=2026-12-12",{headers:{...(role?{cookie:"fixture="+role}:{}),...(from?{"sec-fetch-site":from}:{})}});
(async()=>{
 assert.deepEqual(finance.ownerDocFinance(docs[0]),{netCents:49748,vatCents:9452,purchaseCents:32960,marginCents:16788});
 assert.deepEqual(finance.ownerDocFinance(docs[1]),{netCents:160,vatCents:30,purchaseCents:1030,marginCents:-870});
 assert.deepEqual(finance.ownerDocFinance(docs[3]),{netCents:0,vatCents:0,purchaseCents:206,marginCents:-206});
 assert.equal(finance.ownerDocFinance({paid:0,free:2,grossCents:50}),null);
 for(const [role,site,status] of [[null,null,401],["driver",null,403],["owner","cross-site",403]]){
   const r=await route.GET(req(role,site));assert.equal(r.status,status);assert.equal((await r.json()).currentTotals,undefined);
 }
 assert.equal(ledgerCalls,0);
 const owner=await route.GET(req("owner","same-origin"));
 assert.equal(owner.status,200);assert.equal(owner.headers.get("cache-control"),"private, no-store");
 const result=await owner.json();
 assert.equal(ledgerCalls,1);assert.equal(result.purchaseUnitCents,103);assert.equal(result.issues,1);
 assert.equal(result.currentTotals.grossCents,61340);assert.equal(result.previousTotals.notes,1);
 assert.equal(result.currentTotals.marginCents,result.venues.reduce((sum,v)=>sum+v.current.marginCents,0));
 assert.equal(result.venues.find(v=>v.name==="Cubicon").current.purchaseCents,2266);
 assert.equal(result.venues.find(v=>v.name==="Cubicon").current.grossCents,2140);
 assert.equal(result.currentTotals.grossCents,result.currentTotals.netCents+result.currentTotals.vatCents);
 assert.equal(result.days.length,7);assert.equal(result.days.reduce((sum,d)=>sum+d.totals.grossCents,0),result.currentTotals.grossCents);
 assert.equal(result.days.find(d=>d.date==="2026-12-11").issues,1);
 const day=await (await route.GET(req("owner","same-origin","day"))).json();
 assert.equal(day.current.from,"2026-12-12");assert.equal(day.current.to,"2026-12-12");
 assert.equal(day.currentTotals.grossCents,59390);assert.equal(day.days.length,1);assert.equal(day.days[0].totals.free,9);
 assert.equal(day.previous.from,"2026-12-11");assert.equal(day.previousIssues,1);
 assert.equal((await route.GET(req("driver","same-origin","day"))).status,403);
 const month=await (await route.GET(req("owner","same-origin","month"))).json();
 assert.equal(month.currentTotals.grossCents,65040);assert.equal(month.currentTotals.notes,5);
 const rolling=await (await route.GET(req("owner","same-origin","rolling7"))).json();
 assert.deepEqual(rolling.current,{from:"2026-12-06",to:"2026-12-12"});
 assert.deepEqual(rolling.previous,{from:"2026-11-29",to:"2026-12-05"});
 assert.equal(rolling.currentTotals.delivered,332);
 assert.equal(rolling.previousTotals.delivered,20);
 assert.equal(rolling.historyBounded,false);
 assert.equal((await route.GET(req("driver","same-origin","rolling28"))).status,403);
 assert.equal(period.ownerPeriodRanges("rolling28","2026-12-14","2026-12-14"),null);
 assert.deepEqual(period.ownerPeriodRanges("rolling28","2026-12-13","2026-12-14"),{current:{from:"2026-11-16",to:"2026-12-13"},previous:{from:"2026-10-19",to:"2026-11-15"},inProgress:false});
 console.log("Owner finance: historic prices, grátis, rounding, week/month, rolling trends, partial-data flag and access controls passed.");
})().catch(err=>{console.error(err);process.exit(1)});
