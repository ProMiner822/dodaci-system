const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
function load(file,deps={}){
 const code=fs.readFileSync(path.join(__dirname,"..",file),"utf8"),mod={exports:{}};
 const out=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function("require","module","exports",out)(id=>Object.hasOwn(deps,id)?deps[id]:require(id),mod,mod.exports);return mod.exports;
}
const date="2026-12-25",revision="a".repeat(64),owner="owner@example.invalid";
const completedAt=Date.now()-10000,handedAt=completedAt-1000;
const closeFixture=()=>({revision,changed:false,completed:{completedAt,undelivered:["Not delivered"]},rows:[
 {venue:"Signed",qty:22,state:"sent"},
 {venue:"Unsigned",qty:12,state:"handover",handover:{delivered:10,free:2,at:handedAt}},
 {venue:"Not delivered",qty:20,state:"missing"},
 ],quantities:[{venue:"Signed",actual:{paid:20,free:2,documents:1}},{venue:"Unsigned",actual:null},{venue:"Not delivered",actual:null}]});
const snapshotFixture=()=>({version:1,date,asOf:Date.now(),unresolved:0,historyBounded:false,
 docs:[{number:"DL-1",date,venue:"Signed",paid:20,free:2,grossCents:3800,disposition:"active"},
       {number:"DL-2",date,venue:"Test",paid:0,free:1,grossCents:0,disposition:"test"}],
 unsigned:[{venue:"Unsigned",delivered:10,free:2,at:handedAt}],open:1,followUp:1});
function setup(overrides={}){
 const states=new Map(),mails=[],calls={inspect:0,snapshot:0,write:0,close:0};
 let serial=0;
 const blob={
  get:async(k,o)=>{assert.equal(o.access,"private");assert.equal(o.useCache,false);
   const v=states.get(k);return v?{statusCode:200,stream:new Response(v.raw).body,blob:{size:Buffer.byteLength(v.raw),etag:v.etag}}:null;},
  put:async(k,raw,o)=>{calls.write++;assert.equal(o.access,"private");assert.equal(o.addRandomSuffix,false);
   const current=states.get(k);if(current&&(!o.allowOverwrite||o.ifMatch!==current.etag))throw Error("conflict");
   if(!current&&o.allowOverwrite)throw Error("missing");
   if(overrides.putError?.(JSON.parse(raw),o))throw Error("uncertain write");
   const etag="v"+ ++serial;states.set(k,{raw,etag});
   if(overrides.claimUncertain&&!o.allowOverwrite)throw Error("uncertain create result");
   return {etag};},
 };
 const mail={
  createTransport:()=>({sendMail:async arg=>{mails.push(arg);if(overrides.smtp)throw Error("uncertain SMTP");return overrides.result??{messageId:"mock-id",accepted:[owner],rejected:[]};},
   close:()=>{calls.close++;}}),
 };
 const module=load("lib/driver-audit-mail.ts",{
  "@vercel/blob":blob,nodemailer:mail,"./constants":{supplier:{email:owner}},
  "./driver-finish":{inspectFinish:async()=>{calls.inspect++;return overrides.close?.(calls.inspect)??closeFixture();}},
  "./driver-owner-audit":{ownerAuditSnapshot:async()=>{calls.snapshot++;return overrides.snapshot?.()??snapshotFixture();}},
 });
 return {module,states,mails,calls};
}
(async()=>{
 process.env.GMAIL_USER=owner;process.env.GMAIL_APP_PASSWORD="fake-test-only";
 try{
  const a=setup(),send=a.module.sendOwnerAuditAfterClose;
  assert.equal(await send("2026-02-31",revision),"unavailable");
  assert.equal(await send(date,"x"),"unavailable");
  assert.equal(a.calls.inspect,0);
  assert.equal(await send(date,revision),"sent");
  assert.equal(await send(date,revision),"sent");
  assert.equal(await a.module.ownerAuditMailStatus(date,revision),"sent");
  assert.equal(a.mails.length,1);assert.equal(a.calls.close,1);assert.equal(a.calls.write,2);assert.equal(a.calls.inspect,2);
  assert.deepEqual([...a.states.keys()],["dodaci-system/owner-audit-mail-v1/"+date+"/"+revision+".json"]);
  const mail=a.mails[0];assert.equal(mail.from.address,owner);assert.equal(mail.to,owner);assert.equal(mail.cc,undefined);assert.equal(mail.bcc,undefined);
  assert.equal(mail.subject,"Tropic audit snapshot | "+date+" | "+revision);
  assert.match(mail.text,/DORUČENÉ BEZ PODPÍSANÉHO DL – TREBA VYBAVIŤ \(1\)/);
  assert.match(mail.text,/Unsigned – 10 ks \(z toho 2 grátis\)/);
  assert.match(mail.text,/NEDORUČENÉ PODĽA UZAVRETIA JAZDY \(1\)/);
  assert.match(mail.text,/• Not delivered/);
  const match=mail.text.match(/BEGIN_TROPIC_AUDIT_SNAPSHOT_V1\n([^\n]+)\nEND_TROPIC_AUDIT_SNAPSHOT_V1$/);
  assert.ok(match);const p=JSON.parse(match[1]);
  assert.equal(p.revision,revision);assert.equal(p.completedAt,completedAt);assert.equal(p.docs.length,2);
  assert.deepEqual(p.unsigned, [{venue:"Unsigned",delivered:10,free:2,at:handedAt}]);
  assert.deepEqual(p.undelivered,["Not delivered"]);assert.equal(p.unresolved,0);assert.equal(p.historyBounded,false);
  assert.equal(JSON.stringify(p).includes("fake-test-only"),false);
  assert.equal(JSON.parse([...a.states.values()][0].raw).state,"sent");
  // Concurrent confirmations share a create-if-absent claim.
  const b=setup();await Promise.all([b.module.sendOwnerAuditAfterClose(date,revision),b.module.sendOwnerAuditAfterClose(date,revision)]);
  assert.equal(b.mails.length,1);
  // SMTP uncertainty and failed acceptance never permit a second send.
  for(const override of [{smtp:true},{result:{messageId:"mock",accepted:[]}},{result:{messageId:"mock",accepted:[owner],rejected:["bad"]}}]){
   const f=setup(override);assert.equal(await f.module.sendOwnerAuditAfterClose(date,revision),"review");
   assert.equal(await f.module.sendOwnerAuditAfterClose(date,revision),"review");assert.equal(f.mails.length,1);assert.equal(f.calls.close,1);
  }
  const claim=setup({claimUncertain:true});
  assert.equal(await claim.module.sendOwnerAuditAfterClose(date,revision),"sending");
  assert.equal(await claim.module.sendOwnerAuditAfterClose(date,revision),"sending");assert.equal(claim.mails.length,0);
  const ambiguous=setup({putError:v=>v.state==="sent"});
  assert.equal(await ambiguous.module.sendOwnerAuditAfterClose(date,revision),"review");
  assert.equal(await ambiguous.module.sendOwnerAuditAfterClose(date,revision),"sending");assert.equal(ambiguous.mails.length,1);
  const wrongOwner=setup();process.env.GMAIL_USER="different@example.invalid";
  assert.equal(await wrongOwner.module.sendOwnerAuditAfterClose(date,revision),"unavailable");assert.equal(wrongOwner.calls.write,0);
  process.env.GMAIL_USER=owner;
  for(const invalid of [
   {close:()=>({...closeFixture(),completed:null})},
   {close:i=>({...closeFixture(),...(i===2?{revision:"b".repeat(64),changed:true}:{})})},
   {close:i=>{const f=closeFixture();if(i===2)f.completed.completedAt++;return f;}},
   {snapshot:()=>({...snapshotFixture(),docs:[{...snapshotFixture().docs[0],date:"2026-12-24"}]})},
   {snapshot:()=>({...snapshotFixture(),unsigned:[{venue:"Unsigned",delivered:12,free:2,at:handedAt}]})},
   {snapshot:()=>({...snapshotFixture(),docs:[{...snapshotFixture().docs[0],free:-2}]})},
   {snapshot:()=>({...snapshotFixture(),privateContact:"should-not-leak"})},
  ]){
   const f=setup(invalid);assert.equal(await f.module.sendOwnerAuditAfterClose(date,revision),"unavailable");
   assert.equal(f.calls.write,0);assert.equal(f.mails.length,0);
  }
  // An incomplete but otherwise valid ledger is sent with explicit guard.
  const incomplete=setup({snapshot:()=>({...snapshotFixture(),unresolved:2,historyBounded:true})});
  assert.equal(await incomplete.module.sendOwnerAuditAfterClose(date,revision),"sent");
  const incompleteText=incomplete.mails[0].text;assert.ok(incompleteText.includes('"unresolved":2'));assert.ok(incompleteText.includes('"historyBounded":true'));
  console.log("Owner audit mail: owner-only snapshot, exact date/revision, duplicate & concurrent claim, uncertain state, invalid source, close change and completeness safeguards passed.");
 }finally{
  delete process.env.GMAIL_USER;delete process.env.GMAIL_APP_PASSWORD;
 }
})().catch(err=>{console.error(err);process.exit(1)});
