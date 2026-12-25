const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),z=require("zod"),next=require("next/server");
function load(file,deps={}){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8"),mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);return mod.exports;
}
const date="2026-12-18",today="2026-12-25",venue="Fixture",origin="https://www.tropikavokado.sk",url=origin+"/api/vodic-doklad",proof="a".repeat(64);
let drafts=0,sends=0,reads=0;
class LiveNoteError extends Error{constructor(message,status=409){super(message);this.status=status;}}
const route=load("app/api/vodic-doklad/route.ts",{
 "next/server":next,"@/lib/calculations":{},"@/lib/driver-route":{driverToday:()=>today},
 "@/lib/driver-portal":{portalCookie:"fixture",portalSession:async v=>v==="owner"||v==="driver"?{role:v}:null},
 "@/lib/pdf":{},"@/lib/driver-live-note":{LiveNoteError,liveSelection:z.object({date:z.string(),venue:z.string()}),
  liveDetails:async(s,allow)=>{assert.equal(allow,true);reads++;return {state:"ready",late:true}},liveStatus:async(s,allow)=>{assert.equal(allow,true);return {state:"ready"}},
  liveDraft:async(s,d,f,signature,opts)=>{assert.equal(s.date,date);assert.equal(opts.allowLate,true);assert.equal(opts.priceWithVat,1.9);drafts++;return {state:"ready",draft:{},reviewProof:proof,approval:proof,ordered:d}},
  sendLiveNote:async()=>{sends++;return "sent"}}, "@/lib/driver-test-mail":{}
});
const get=role=>new next.NextRequest(url+"?"+new URLSearchParams({date,venue}),{headers:{cookie:"fixture="+role}});
const tiny=Buffer.alloc(33);Buffer.from("89504e470d0a1a0a","hex").copy(tiny);tiny.write("IHDR",12);tiny.writeUInt32BE(1,16);tiny.writeUInt32BE(1,20);
const signature="data:image/png;base64,"+tiny.toString("base64");
const draft={action:"draft",stop:{date,venue},delivered:36,free:2,latePrice:1.9};
const send={...draft,action:"confirm-send",signature,approval:true,proof};
const post=(role,body)=>new next.NextRequest(url,{method:"POST",headers:{origin,"content-type":"application/json",cookie:"fixture="+role},body:JSON.stringify(body)});
(async()=>{
 assert.equal((await route.GET(get("driver"))).status,403);assert.equal((await route.GET(get("owner"))).status,200);assert.equal(reads,1);
 assert.equal((await route.POST(post("driver",draft))).status,403);assert.equal((await route.POST(post("driver",send))).status,403);
 assert.equal(drafts,0);assert.equal(sends,0);assert.equal((await route.POST(post("owner",draft))).status,200);
 assert.equal((await route.POST(post("owner",{...send,proof:"b".repeat(64)}))).status,409);assert.equal(sends,0);
 assert.equal((await route.POST(post("owner",send))).status,200);assert.equal(sends,1);
 console.log("Historical signing API: driver denied, owner-only preview, valid proof and explicit signature before send.");
})().catch(err=>{console.error(err);process.exit(1)});
