import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";

let record;
let reads=[];
globalThis.__deliveryStatusFixture={
  read:(date,venue)=>{reads.push([date,venue]);return record;},
};
const modules=new Map([
  ["./calculations",'export const calculateDeliveryPrices=()=>{throw Error("unexpected pricing");}'],
  ["./driver-quantities",'export const movedCubicon="EDOKIN Cubicon · samostatný presun"; export const driverAllowsFree=()=>{throw Error("unexpected quantities");}'],
  ["./driver-route",'export const driverToday=()=> "2026-12-11"; export const fetchDriverRoute=()=>{throw Error("unexpected route fetch");}'],
  ["./driver-note-email",'export const driverNoteEmail=()=>{throw Error("unexpected message");}; export const renderDriverNoteEmail=driverNoteEmail;'],
  ["./formatting",'export const formatDateSK=()=>{throw Error("unexpected formatting");}'],
  ["./pdf",'export const generateDeliveryPDF=()=>{throw Error("unexpected PDF");}'],
  ["./storage",'export const getCompanies=()=>{throw Error("unexpected company read");}'],
  ["./driver-route-records", `
    export const readRouteRecord=(...args)=>globalThis.__deliveryStatusFixture.read(...args);
    export const handoverTermsSchema={parse:v=>v};export const latestHandover=r=>r?.handover?.at(-1);export const routeState=(value)=>value?.state??"ready";
    export const extraQty=()=>0, extraFree=()=>0, normalizeVenue=(v)=>v,
      receiptPath=()=>{}, supplementalCubicon="", supplementalCubiconBase="", venueKey=()=>{};
    export const legacyReceipts=()=>{throw Error("unexpected history read");};
    export const writeRouteRecord=()=>{throw Error("unexpected write");};
    export class DriverRouteError extends Error{constructor(message,status=409){super(message);this.status=status;}}
  `],
]);
const hooks=registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.endsWith("/lib/driver-live-note.ts")&&modules.has(specifier))
    return {url:"data:text/javascript,"+encodeURIComponent(modules.get(specifier)),shortCircuit:true};
  return next(specifier,context);
}});
const {liveStatus}=await import("../lib/driver-live-note.ts");
hooks.deregister();
const target={date:"2026-12-11",venue:"Test Outlet"};

test("current stop status does not wait on route, PDF, registry or sender",async()=>{
  reads=[]; record=null;
  assert.deepEqual(await liveStatus(target),{state:"ready"});
  record={value:{venue:target.venue,state:"sending",sale:{paid:21}}};
  assert.deepEqual(await liveStatus(target),{state:"sending"});
  record.value.state="sent";
  assert.deepEqual(await liveStatus(target),{state:"sent"});
  assert.deepEqual(reads,[["2026-12-11","Test Outlet"],["2026-12-11","Test Outlet"],["2026-12-11","Test Outlet"]]);
});
test("status does not expose a stored record for a differently spelled or historical stop",async()=>{
  record={value:{venue:"Different Outlet",state:"sent"}};
  await assert.rejects(liveStatus(target),{status:404});
  reads=[];
  await assert.rejects(liveStatus({...target,date:"2026-12-10"}),{status:409});
  assert.deepEqual(reads,[]);
});
