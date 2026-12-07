"use client";
import { useEffect, useState } from "react";
type Account={name:string;role:"owner"|"driver";state:string};
const panel="rounded-2xl border border-[#d7e4dc] bg-white p-5";
export default function SetupAccounts(){
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [names,setNames]=useState<Record<string,string>>({});
  const [links,setLinks]=useState<Record<string,string>>({});
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [connection,setConnection]=useState("");
  const [publicKey,setPublicKey]=useState("");
  async function load(){
    const r=await fetch("/api/vodic?mode=setup",{cache:"no-store"});
    const p=await r.json();if(!r.ok)throw Error(p.error);setAccounts(p.accounts);
  }
  useEffect(()=>{void load().catch(e=>setError(e.message));},[]);
  async function issue(a:Account){
    const name=names[a.role]??a.name;
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/vodic",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"enroll",name,role:a.role})});
      const p=await r.json();if(!r.ok)throw Error(p.error);
      const url=new URL("/vodic",location.origin);url.hash=new URLSearchParams({user:p.name,setup:p.token}).toString();
      setLinks(v=>({...v,[a.role]:url.href}));await load();
    }catch(e){setError(e instanceof Error?e.message:"Odkaz sa nepodarilo vytvoriť.");}finally{setBusy(false);}
  }
  async function prepareConnection(){
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/vodic",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"connect"})});
      const p=await r.json();if(!r.ok)throw Error(p.error);setPublicKey(p.publicKey);
    }catch{setError("Pripojenie sa nepodarilo pripraviť.");}finally{setBusy(false);}
  }
  async function verifyConnection(){
    const iso=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Bratislava"}).format(new Date());
    const date=new Date(Date.parse(iso+"T00:00:00Z")+86400000).toISOString().slice(0,10);
    try{
      const r=await fetch("/api/vodic?mode=connection&date="+encodeURIComponent(date),{cache:"no-store"});
      const p=await r.json();if(!r.ok)throw Error(p.error);
      setConnection("Objednávky načítané · "+p.date+" · "+p.stops+" zastávok · "+p.pieces+" ks");
    }catch{setConnection("Objednávky sa teraz nepodarilo načítať.");}
  }
  return <main className="min-h-screen bg-[#f3f8f3] px-4 py-10 text-[#173429]">
    <div className="mx-auto max-w-lg space-y-4">
      <header className="rounded-2xl bg-[#153b2c] px-5 py-5 text-white"><p className="text-sm text-[#ddf4a9]">TROPIC AVOKÁDA</p><h1 className="text-2xl font-bold">Prístupy do Rozvozu</h1></header>
      <p className="text-sm">Aktivačný odkaz platí 24 hodín a dá sa použiť iba raz. Nový odkaz zruší predchádzajúci nepoužitý odkaz.</p>
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {accounts.map(a=><section key={a.role} className={panel}>
        <h2 className="text-lg font-bold">{a.role==="owner"?"Správca":"Vodička"}</h2>
        <p className="text-sm">{a.role==="owner"?"Správca rozvozu":"Vodička, iba pridelené zastávky"}</p>
        {a.state==="active"?<p className="mt-2 text-sm">Účet je aktivovaný.</p>:
          <div className="mt-3 space-y-3">
            <label className="block text-sm">Prihlasovacie meno ({a.role==="owner"?"správca":"vodička"})
              <input aria-label={"Prihlasovacie meno "+a.role} autoComplete="off" maxLength={29} value={names[a.role]??a.name} onChange={e=>{const v=e.target.value;setNames(p=>({...p,[a.role]:v}));}} className="mt-1 w-full rounded border p-2"/>
            </label>
            <button type="button" disabled={busy||!(names[a.role]??a.name)} onClick={()=>void issue(a)} className="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50">{a.state==="ready"?"Obnoviť odkaz":"Vytvoriť odkaz"} ({a.role==="owner"?"správca":"vodička"})</button>
          </div>}
        {links[a.role]&&<label className="mt-3 block text-sm">Aktivačný odkaz pre {a.name}<input aria-label={"Aktivačný odkaz "+a.role} readOnly value={links[a.role]} className="mt-1 w-full rounded border p-2" onFocus={e=>e.currentTarget.select()}/></label>}
      </section>)}
      <section className={panel+" space-y-3"}>
        <h2 className="font-bold">Pripojenie objednávok</h2>
        <div className="flex flex-wrap gap-3"><button className="underline" disabled={busy} onClick={()=>void prepareConnection()}>Zobraziť verejný kľúč prepojenia</button><button className="underline" onClick={()=>void verifyConnection()}>Overiť objednávky na zajtra</button></div>
        {publicKey&&<label className="block text-sm">Verejný kľúč prepojenia<input aria-label="Verejný kľúč prepojenia" readOnly className="mt-1 w-full rounded border p-2" value={publicKey}/></label>}
        {connection&&<p role="status">{connection}</p>}
      </section>
      <a href="/vodic" className="underline">Otvoriť Rozvoz</a>
    </div>
  </main>;
}
