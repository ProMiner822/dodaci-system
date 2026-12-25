import test from "node:test";
import assert from "node:assert/strict";
import {ownerTrends} from "../lib/driver-owner-trends.ts";
const v=(name,current,previous,issues=0,previousIssues=0)=>({name,current:{delivered:current,free:0,notes:current?1:0},previous:{delivered:previous,free:0,notes:previous?1:0},issues,previousIssues});
test("trends differentiate real change, no baseline, no current docs and equal quantities",()=>{
 const r=ownerTrends({venues:[v("Up",150,100),v("Down",50,100),v("Same",50,50),v("No baseline",5,0),v("No current",0,10),v("No data",0,0)],issues:0,previousIssues:0,historyBounded:false});
 assert.deepEqual(r.counts,{up:1,down:1,same:1,"no-baseline":1,"no-current":1,uncertain:0});
 assert.equal(r.rows.find(x=>x.name==="Up").percent,50);
 assert.equal(r.rows.find(x=>x.name==="Down").delta,-50);
 assert.equal(r.rows.find(x=>x.name==="No baseline").percent,null);
 assert.equal(r.rows.find(x=>x.name==="No current").percent,-100);
 assert.equal(r.rows.length,5);
});
test("named issue hides that outlet trend, unknown issue or bounded archive suppresses all trends",()=>{
 const venues=[v("A",150,100,1),v("B",50,100)];
 let r=ownerTrends({venues,issues:1,previousIssues:0,historyBounded:false});
 assert.equal(r.rows.find(x=>x.name==="A").state,"uncertain");
 assert.equal(r.rows.find(x=>x.name==="A").percent,null);
 assert.equal(r.rows.find(x=>x.name==="B").state,"down");
 r=ownerTrends({venues,issues:2,previousIssues:0,historyBounded:false});
 assert.ok(r.rows.every(x=>x.state==="uncertain"));
 r=ownerTrends({venues,issues:1,previousIssues:0,historyBounded:true});
 assert.ok(r.rows.every(x=>x.percent===null));
});
