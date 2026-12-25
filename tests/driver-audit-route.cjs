const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),z=require("zod"),next=require("next/server");
function load(file,deps){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8"),mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);return mod.exports;
}
const date="2026-12-25",revision="a".repeat(64),origin="https://www.tropikavokado.sk",url=origin+"/api/vodic";
let callbacks=[],calls=0,fail=false;
class DriverRouteError extends Error{constructor(message,status=409){super(message);this.status=status;}}
const route=load("app/api/vodic/route.ts",{
 "next/server":{...next,after:f=>callbacks.push(f)},
 "@/lib/auth":{},
 "@/lib/driver-portal":{portalCookie:"fixture",portalSession:async v=>v==="driver"?{role:v,name:v}:null},
 "@/lib/driver-addons":{addonFields:{date:z.string(),venue:z.string(),qty:z.number(),requestId:z.string()}},
 "@/lib/driver-handover":{handoverFields:{stop:z.object({date:z.string(),venue:z.string()}),delivered:z.number()}},
 "@/lib/driver-audit-mail":{sendOwnerAuditAfterClose:async(d,r)=>{assert.equal(d,date);assert.equal(r,revision);calls++;throw Error("simulated mail failure");},
   readOwnerAuditState:async(d,r)=>{assert.equal(d,date);assert.equal(r,revision);return "review";}},
 "@/lib/driver-finish":{finishFields:{date:z.string(),revision:z.string(),undelivered:z.array(z.string())},
   finishRoute:async()=>{if(fail)throw new DriverRouteError("closure failed");return {completedAt:1,undelivered:[]};}},
 "@/lib/driver-start":{startDate:z.string()},
 "@/lib/driver-route-records":{DriverRouteError},
 "@/lib/driver-route":{driverToday:()=>date,driverDate:d=>d===date}
});
const post=(role,from=origin)=>new next.NextRequest(url,{method:"POST",headers:{origin:from,"content-type":"application/json",...(role?{cookie:"fixture="+role}:{})},body:JSON.stringify({action:"finish",date,revision,undelivered:[]})});
const get=(role,rev=revision)=>new next.NextRequest(url+"?mode=audit-status&date="+date+"&revision="+rev,{headers:role?{cookie:"fixture="+role}:{}});
(async()=>{
 assert.equal((await route.POST(post(null))).status,403);assert.equal((await route.POST(post("driver","https://example.invalid"))).status,403);
 fail=true;assert.equal((await route.POST(post("driver"))).status,409);assert.equal(callbacks.length,0);fail=false;
 const r=await route.POST(post("driver"));assert.equal(r.status,200);assert.deepEqual(await r.json(),{completedAt:1,undelivered:[]});
 assert.equal(callbacks.length,1);assert.equal(calls,0);await callbacks[0]();assert.equal(calls,1);
 assert.equal((await route.GET(get(null))).status,401);assert.equal((await route.GET(get("driver","invalid"))).status,400);
 const verified=await route.GET(get("driver"));assert.equal(verified.status,200);assert.deepEqual(await verified.json(),{state:"review"});
 console.log("Audit route: authenticated exact-origin closure only, callback after response, mail failure does not alter closure, protected status passed.");
})().catch(err=>{console.error(err);process.exit(1)});
