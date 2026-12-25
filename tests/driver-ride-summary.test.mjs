import test from "node:test";
import assert from "node:assert/strict";
import {legacyActuals,actualForStop,summarizeRide} from "../lib/driver-ride-summary.ts";
test("physical, billable, grátis and differences use confirmed amounts, not plan",()=>{
 const rows=[{venue:"Test A",qty:36,state:"sent"},{venue:"Test B",qty:180,state:"sent"},{venue:"Other",qty:20,state:"missing"}];
 const quantities=[{venue:"Test A",actual:{paid:45,free:0,documents:1}},{venue:"Test B",actual:{paid:144,free:36,documents:1}}];
 const s=summarizeRide(rows,quantities,["Other"]);
 assert.deepEqual([s.planned,s.paid,s.free,s.physical,s.sent,s.documents],[236,189,36,225,2,2]);
 assert.deepEqual(s.differences.map(r=>[r.venue,r.difference]),[["Test A",9],["Other",-20]]);
 assert.equal(summarizeRide(rows,quantities).details[2].total,null);
});
test("missing and pending actuals are never inferred from plan",()=>{
 const s=summarizeRide([{venue:"A",qty:100,state:"sent"},{venue:"B",qty:200,state:"sending"}],[{venue:"B",actual:{paid:200,free:0,documents:1}}]);
 assert.equal(s.physical,0);assert.equal(s.unknown,1);assert.equal(s.sent,1);
 assert.ok(s.details.every(r=>r.total===null));
 assert.equal(actualForStop("review",{state:"review",sale:{paid:42,free:1}},undefined),null);
 assert.equal(actualForStop("sent",{state:"sent"},undefined),null);
 assert.equal(actualForStop("sent",{state:"sent",sale:{paid:10,free:0}},null),null);
 assert.deepEqual(actualForStop("sent",{state:"sent",sale:{paid:9,free:3}},undefined),{paid:9,free:3,documents:1});
});
test("legacy history dedupes documents, excludes failures, detects conflicting numbers and absent quantities",()=>{
 const item={company:"A",deliveryNumber:"DL-a",quantity:10,freeQuantity:2,status:"sent"};
 const normalize=s=>s.toLowerCase();
 const result=legacyActuals([item,item,{...item,deliveryNumber:"DL-b",quantity:5,freeQuantity:0},{...item,company:"B",deliveryNumber:"DL-c",freeQuantity:undefined},{...item,company:"C",deliveryNumber:"DL-d",status:"failed"}],normalize);
 assert.deepEqual(result.get("a"),{paid:15,free:2,documents:2});assert.equal(result.get("b"),null);assert.equal(result.has("c"),false);
 const conflicting=legacyActuals([item,{...item,company:"B"}],normalize);
 assert.equal(conflicting.get("a"),null);assert.equal(conflicting.get("b"),null);
});
