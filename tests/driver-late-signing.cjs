const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),z=require("zod");
function load(file,deps={}){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8"),mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);return mod.exports;
}
const date="2026-12-18",today="2026-12-25",venue="Fixture";
const event={id:"test",delivered:36,free:2,at:1,reason:"No signature",by:"driver"};
const terms={name:venue,address:"Old address",ico:"1",icdph:"SK1",priceWithVat:1.9};
const initial={state:"ready",venue,handover:[event],handoverTerms:terms,created:1};
let record=structuredClone(initial),etag="v1",sends=0,rendered,mail,legacySent=false;
class Precondition extends Error{}
class RouteError extends Error{constructor(message,status=409){super(message);this.status=status;}}
const db={DriverRouteError:RouteError,extraQty:()=>0,extraFree:()=>0,legacyReceipts:async()=>new Set(legacySent?[venue.toLowerCase()]:[]),
 normalizeVenue:s=>s.toLowerCase(),readRouteRecord:async(d,v)=>d===date&&v===venue&&record?{value:record,etag}:null,latestHandover:r=>r?.handover?.at(-1)?.voided?undefined:r?.handover?.at(-1),
 handoverTermsSchema:{parse:v=>v},receiptPath:()=> "fixture.pdf",routeState:r=>r?.state??"ready",supplementalCubicon:"other supplement",supplementalCubiconBase:"other",
 venueKey:()=>"0123456789abcdef",writeRouteRecord:async(d,v,r,expected)=>{assert.equal(d,date);assert.equal(v,venue);if(expected!==etag)throw new Precondition();record=r;etag+="x";return {etag};}};
const m=load("lib/driver-live-note.ts",{
 "@vercel/blob":{BlobPreconditionFailedError:Precondition,put:async()=>({}),get:async()=>null},
 nodemailer:{createTransport:()=>({sendMail:async v=>{mail=v;sends++;return {messageId:"fixture-mail",accepted:["fixture@example.invalid"]}},close(){}})},
 "./calculations":{calculateDeliveryPrices:(q,p)=>({totalWithVat:q*p,totalWithoutVat:q*p/1.19,vatAmount:q*p-q*p/1.19})},
 "./driver-quantities":{driverAllowsFree:()=>true,movedCubicon:"moved"},
 "./driver-route":{driverToday:()=>today,fetchDriverRoute:async()=>{throw Error("Historical flow must not fetch today's route");}},
 "./driver-note-email":{driverNoteEmail:v=>v,renderDriverNoteEmail:()=>({text:"fixture"})},
 "./formatting":{formatDateSK:s=>s.split("-").reverse().join(".")},
 "./pdf":{generateDeliveryPDF:async data=>{rendered=data;return new Uint8Array([37,80,68,70]);}},
 "./storage":{getCompanies:async()=>[{name:venue,address:"Current address",email:"fixture@example.invalid",ico:"1",icdph:"SK1",priceWithVat:2.1}]},
 "./driver-route-records":db});
(async()=>{
 process.env.GMAIL_USER="fixture@example.invalid";process.env.GMAIL_APP_PASSWORD="fake";process.env.JWT_SECRET="not-a-production-secret";
 try{
  const selection={date,venue};
  await assert.rejects(m.liveDraft(selection,36,2,"",{}),e=>e.status===409);
  await assert.rejects(m.liveDraft({...selection,date:"2026-09-01"},36,2,"",{allowLate:true}),e=>e.status===400);
  const detail=await m.liveDetails(selection,true);
  assert.equal(detail.termsCaptured,true);assert.equal(detail.priceWithVat,1.9);assert.equal(detail.address,"Old address");
  await assert.rejects(m.liveDraft(selection,35,2,"",{allowLate:true}),e=>e.status===409);
  await assert.rejects(m.liveDraft(selection,36,2,"",{allowLate:true,priceWithVat:2.1}),e=>e.status===409);
  const prepared=await m.liveDraft(selection,36,2,"ACTUAL_SIGNATURE",{allowLate:true});
  assert.equal(prepared.data.date,date);assert.equal(prepared.data.signatureDate,new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",day:"numeric",month:"numeric",year:"numeric"}).format(new Date()));assert.notEqual(prepared.data.signatureDate,"18. 12. 2026");
  assert.equal(prepared.data.priceWithVat,1.9);assert.equal(prepared.data.address,"Old address");assert.equal(prepared.data.quantity,34);assert.equal(prepared.data.freeQuantity,2);
  assert.equal(prepared.draft.historical.deliveryDate,"18.12.2026");assert.equal(prepared.draft.historical.priceWithVat,1.9);
  record={...initial,handoverTerms:undefined};
  const noTerms=await m.liveDetails(selection,true);assert.equal(noTerms.termsCaptured,false);assert.equal(noTerms.priceWithVat,2.1);
  await assert.rejects(m.liveDraft(selection,36,2,"",{allowLate:true}),e=>e.status===400);
  const reviewed=await m.liveDraft(selection,36,2,"ACTUAL_SIGNATURE",{allowLate:true,priceWithVat:1.85});
  assert.equal(reviewed.data.priceWithVat,1.85);assert.equal(reviewed.data.address,"Current address");
  legacySent=true;await assert.rejects(m.liveDraft(selection,36,2,"",{allowLate:true,priceWithVat:1.85}));legacySent=false;
  record={...initial,handover:[]};await assert.rejects(m.liveDraft(selection,36,2,"",{allowLate:true}),e=>e.status===404);
  record=structuredClone(initial);
  const ready=await m.liveDraft(selection,36,2,"ACTUAL_SIGNATURE",{allowLate:true});
  assert.equal(await m.sendLiveNote(selection,ready),"sent");assert.equal(rendered.date,date);assert.equal(rendered.signatureDate,ready.data.signatureDate);assert.equal(mail.to,"fixture@example.invalid");
  assert.equal(record.state,"sent");assert.equal(record.handover.length,1);assert.equal(record.sale.number,"DL-20261218-R0123456789ab");assert.equal(record.sale.paid,34);
  assert.equal(await m.sendLiveNote(selection,ready),"sent");assert.equal(sends,1);
  assert.equal((await m.liveStatus(selection,true)).state,"sent");
  const pending=load("lib/driver-owner-pending.ts",{"./driver-route":{driverToday:()=>today},"./driver-route-records":{ownerRouteRecordRange:async(from,to)=>{assert.equal(to,today);return [
    {date,record:initial},{date,record},{date:"2026-12-12",record:{...initial,handover:[{...event,voided:true}]}},{date,record:null}];},latestHandover:db.latestHandover,routeState:db.routeState}});
  const report=await pending.ownerPendingHandovers();assert.equal(report.rows.length,1);assert.equal(report.rows[0].date,date);assert.equal(report.issues,1);
  console.log("Historical handover: owner/date scope, missing record/duplicate lock, original date & real signature date, captured/manual price, actual quantity, single send, pending backlog passed.");
 }finally{delete process.env.GMAIL_USER;delete process.env.GMAIL_APP_PASSWORD;delete process.env.JWT_SECRET;}
})().catch(err=>{console.error(err);process.exit(1)});
