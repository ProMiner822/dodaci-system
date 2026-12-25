import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {orderGratisDefault} from "../lib/driver-quantities.ts";
const today="2026-12-12", venue="Sushitime";
const fixture={venue,ordered:320,orderWriteoff:10,plannedFree:0};
test("SushiTime gets 10 gratis from 320 total and keeps the approved outlet scope",()=>{
  assert.deepEqual(orderGratisDefault(fixture),{value:"10",review:false});
  assert.equal(orderGratisDefault({...fixture,venue:"EDOKIN Cubicon"}).value,"10");
  for(const venue of ["Iasai","MoggCafe","Kazumi Podunajske"])assert.equal(orderGratisDefault({...fixture,venue}).value,"10");
  for(const venue of ["Kazumi Nitra","EDOKIN Central","EDOKIN Cubicon · ďalšia dodávka"])assert.equal(orderGratisDefault({...fixture,venue}).value,"0");
  assert.equal(orderGratisDefault({...fixture,orderWriteoff:0,plannedFree:2}).value,"2");
  assert.equal(orderGratisDefault(undefined).value,"0");
});
test("conflicting amounts and excess write-off require a driver decision",()=>{
  assert.deepEqual(orderGratisDefault({...fixture,plannedFree:2}),{value:"",review:true});
  assert.deepEqual(orderGratisDefault({...fixture,ordered:5}),{value:"",review:true});
});
const stub=(source)=>({source});
const absolute=(s)=>new URL(s,import.meta.url).href;
const modules=new Map([
  ["./calculations",absolute("../lib/calculations.ts")],
  ["./constants",absolute("../lib/constants.ts")],
  ["./driver-quantities",absolute("../lib/driver-quantities.ts")],
  ["./driver-note-email",absolute("../lib/driver-note-email.ts")],
  ["./sanitize",absolute("../lib/sanitize.ts")],
  ["./driver-route",stub('export const driverToday=()=> "2026-12-12"; export const fetchDriverRoute=async()=>({closed:true,stops:[{venue:"Sushitime",qty:320,orderWriteoff:10},{venue:"EDOKIN Cubicon · samostatný presun",qty:10,orderWriteoff:9,movedDelivery:true}]});')],
  ["./formatting",absolute("../lib/formatting.ts")],
  ["./pdf",stub('export const generateDeliveryPDF=()=>{throw Error("unexpected PDF write");}')],
  ["./storage",stub('export const getCompanies=async()=>[{name:"Sushitime",address:"Test 1",ico:"12345678",email:"fixture@example.invalid",priceWithVat:1.85},{name:"EDOKIN Cubicon",address:"Test 2",ico:"87654321",email:"cubicon@example.invalid",priceWithVat:1.90}];')],
  ["./driver-route-records",stub('export const readRouteRecord=async(_date,venue)=>venue==="EDOKIN Cubicon"?{value:{state:"sent"}}:null, routeState=r=>r?.state??"ready",latestHandover=r=>r?.handover?.at(-1),handoverTermsSchema={parse:v=>v}, extraQty=()=>0, extraFree=()=>0, normalizeVenue=v=>v.toLowerCase(), receiptPath=()=>{}, supplementalCubicon="", supplementalCubiconBase="EDOKIN Cubicon", venueKey=()=>"0123456789abcdef"; export const legacyReceipts=async()=>new Map(); export const writeRouteRecord=()=>{throw Error("unexpected write");}; export class DriverRouteError extends Error{}')],
]);
const require=createRequire(import.meta.url),cache=new Map();
function sourceFile(url){
  if(cache.has(url))return cache.get(url);
  const compiled=ts.transpileModule(readFileSync(new URL(url),"utf8"),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  cache.set(url,exports);
  const resolveModule=(id)=>{
    if(!modules.has(id))return require(id);
    const target=modules.get(id);
    if(typeof target==="string")return sourceFile(target);
    const values=target.source.replace(/export /g,"");
    const keys={
      "./driver-route":["driverToday","fetchDriverRoute"],"./pdf":["generateDeliveryPDF"],"./storage":["getCompanies"],
      "./driver-route-records":["readRouteRecord","routeState","latestHandover","handoverTermsSchema","extraQty","extraFree","normalizeVenue","receiptPath","supplementalCubicon","supplementalCubiconBase","venueKey","legacyReceipts","writeRouteRecord","DriverRouteError"],
    }[id];
    return new Function(values+"; return {"+[...new Set(keys)].filter(k=>k!=="v").map(k=>k+":typeof "+k+"===\"undefined\"?undefined:"+k).join(",")+"};")();
  };
  new Function("require","exports",compiled)(resolveModule,exports);
  return exports;
}
const {liveDraft}=sourceFile(absolute("../lib/driver-live-note.ts"));
process.env.GMAIL_USER="fixture@example.invalid";
process.env.GMAIL_APP_PASSWORD="fake-unsupported";
process.env.JWT_SECRET="not-a-production-secret";
test("the existing draft receives 320 total and makes the PDF data 310 paid, 10 free and 573.50",async()=>{
  const ready=await liveDraft({date:today,venue},fixture.ordered,Number(orderGratisDefault(fixture).value),"");
  assert.equal(ready.data.quantity,310);
  assert.equal(ready.data.freeQuantity,10);
  assert.equal(ready.data.totalWithVat,573.5);
  assert.equal(ready.draft.body.count,"320 (z toho 10 ks grátis)");
});

test("moved Cubicon delivery uses the original company, 1 paid and 9 free, without writing or sending",async()=>{
 const venue="EDOKIN Cubicon · samostatný presun",ordered=10,orderWriteoff=9;
 const f=Number(orderGratisDefault({venue,ordered,orderWriteoff}).value);
 const draft=await liveDraft({date:today,venue},ordered,f,"");
 assert.equal(draft.data.quantity,1);assert.equal(draft.data.freeQuantity,9);
 assert.equal(draft.data.totalWithVat,1.9);assert.equal(draft.data.customerName,"EDOKIN Cubicon");
 assert.equal(draft.draft.body.count,"10 (z toho 9 ks grátis)");
});
