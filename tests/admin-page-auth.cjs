const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
let role=null, token;
const imports={
 "next/headers":{cookies:async()=>({get:()=>token?{value:token}:undefined})},
 "next/navigation":{redirect:p=>{throw Error("REDIRECT:"+p)}},
 "@/lib/driver-portal":{portalCookie:"fixture",portalSession:async v=>v==="fixture"?{role,name:"fixture"}:null},
 "@/lib/driver-route":{driverToday:()=>"2026-12-22"},
 "./dashboard":{default:function Dashboard(){}},
 "./admin.css":{},
};
const mod={exports:{}};
const source=fs.readFileSync(path.join(__dirname,"../app/vodic/admin/page.tsx"),"utf8");
const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
new Function("require","module","exports",out)(id=>Object.hasOwn(imports,id)?imports[id]:require(id),mod,mod.exports);
(async()=>{
 const page=mod.exports.default;
 await assert.rejects(page(),/REDIRECT:\/vodic/);
 token="fixture"; role="driver";await assert.rejects(page(),/REDIRECT:\/vodic/);
 role="owner";const view=await page();assert.equal(view.props.today,"2026-12-22");assert.equal(view.props.displayName,"fixture");assert.equal(view.type,imports["./dashboard"].default);
 assert.equal(mod.exports.dynamic,"force-dynamic");
 assert.deepEqual(mod.exports.metadata.robots,{index:false,follow:false});
 console.log("Admin page rejects anonymous and driver sessions and allows owner only.");
})().catch(err=>{console.error(err);process.exit(1)});
