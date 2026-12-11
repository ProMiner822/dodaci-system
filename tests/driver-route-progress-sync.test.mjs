import test from "node:test";
import assert from "node:assert/strict";
import {pendingConfirmationVenues,reconcileConfirmedRoute} from "../app/vodic/route-progress-sync.ts";
const date="2026-12-11";
const live={date,stops:[{venue:"Iasai",qty:36},{venue:"SushiTime",qty:210},{venue:"MoggCafe",qty:80}],
  progress:{Iasai:"sending",MoggCafe:"sent"}};
const snapshot=progress=>({date,closed:true,progress});
test("open list moves a confirmed stop without the stalled POST completing or a page reload",()=>{
  assert.deepEqual(pendingConfirmationVenues(live,["Iasai"]),["Iasai"]);
  assert.equal(reconcileConfirmedRoute(live,snapshot({Iasai:"sending"}),date,["Iasai"]),live);
  const next=reconcileConfirmedRoute(live,snapshot({Iasai:"sent",SushiTime:"sent",MoggCafe:"sending"}),date,["Iasai"]);
  assert.deepEqual(next.progress,{Iasai:"sent",MoggCafe:"sent"});
  assert.equal(next.stops,live.stops);
  assert.deepEqual(pendingConfirmationVenues(next,["Iasai"]),[]);
  assert.equal(reconcileConfirmedRoute(next,snapshot({Iasai:"sending"}),date,["Iasai"]),next);
});
test("only today's matching read confirms tracked stops, even without an existing progress map",()=>{
  const selected={...live,progress:null};
  assert.equal(reconcileConfirmedRoute(selected,{...snapshot({Iasai:"sent"}),date:"2026-12-12"},date,["Iasai"]),selected);
  assert.equal(reconcileConfirmedRoute(selected,{...snapshot({Iasai:"sent"}),closed:false},date,["Iasai"]),selected);
  assert.equal(reconcileConfirmedRoute(selected,snapshot({Iasai:"review"}),date,["Iasai"]),selected);
  assert.deepEqual(pendingConfirmationVenues(selected,["Iasai","unknown"]),["Iasai"]);
  assert.deepEqual(reconcileConfirmedRoute(selected,snapshot({Iasai:"sent"}),date,["Iasai"]).progress,{Iasai:"sent"});
});
