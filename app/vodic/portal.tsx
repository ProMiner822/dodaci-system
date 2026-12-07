"use client";
import { useEffect, useState } from "react";
type Session={name:string;role:"owner"|"driver"};
type Stop={venue:string;address:string;qty:number};
const box="rounded-2xl border border-[#d7e4dc] bg-white p-5";
const field="w-full rounded-lg border border-[#adc3b6] bg-white px-3 py-2 text-[#172b25]";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const day=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Bratislava"}).format(new Date());
function crates(n:number){const c=Math.floor(n/18),r=n%18;return c?c+" "+(c===1?"bedňa":c<=4?"bedne":"bední")+(r?" + "+r+" ks":""):n+" ks";}
async function api(url="/api/vodic",payload?:unknown){
  const res=await fetch(url,{cache:"no-store",...(payload?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)}:{})});
  const p=await res.json();if(!res.ok)throw Error(p.error||"Akciu sa nepodarilo dokončiť.");return p;
}
export default function DriverPortal(){
  const [user,setUser]=useState<Session|null>(null),[checking,setChecking]=useState(true),[name,setName]=useState(""),[password,setPassword]=useState("");
  const [setup,setSetup]=useState(""),[date,setDate]=useState(day),[stops,setStops]=useState<Stop[]>([]),[revision,setRevision]=useState<string|null>(null);
  const [loaded,setLoaded]=useState(""),[routeError,setRouteError]=useState(""),[error,setError]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
  const [current,setCurrent]=useState(""),[next,setNext]=useState("");
  useEffect(()=>{
    const q=new URLSearchParams(location.hash.slice(1));
    if(q.has("setup")&&q.has("user")){
      setSetup(q.get("setup")||"");setName(q.get("user")||"");history.replaceState(null,"",location.pathname);
      setChecking(false);return;
    }
    void api("/api/vodic?mode=session").then(setUser).catch(()=>{}).finally(()=>setChecking(false));
  },[]);
  useEffect(()=>{
    if(!user)return;
    const c=new AbortController();
    setStops([]);setLoaded("");setRouteError("");setNote("");
    fetch("/api/vodic?mode=route&date="+encodeURIComponent(date),{cache:"no-store",signal:c.signal}).then(async res=>{
      const p=await res.json();if(!res.ok)throw Error(p.error);
      if(!c.signal.aborted){setStops(p.stops);setRevision(p.revision??null);setLoaded(date);}
    }).catch(e=>{if(!c.signal.aborted)setRouteError(e.message);});
    return ()=>c.abort();
  },[user,date]);
  async function run(work:()=>Promise<void>){
    setBusy(true);setError("");setNote("");
    try{await work();}catch(e){setError(e instanceof Error?e.message:"Niečo sa nepodarilo.");}finally{setBusy(false);}
  }
  async function login(){
    await api("/api/vodic",setup?{action:"activate",name,token:setup,password}:{action:"login",name,password});
    setPassword("");setSetup("");setUser(await api("/api/vodic?mode=session"));
  }
  async function save(){
    const today=date;await api("/api/vodic",{action:"assign",date:today,stops,revision});
    const p=await api("/api/vodic?mode=route&date="+encodeURIComponent(today));setStops(p.stops);setRevision(p.revision);
    setNote("Zastávky pre vodičku boli uložené.");
  }
  return <main className="min-h-screen bg-[#f3f8f3] px-4 py-8 text-[#172b25]">
    <div className="mx-auto max-w-xl space-y-4">
      <header className="rounded-2xl bg-[#153b2c] p-5 text-white"><p className="text-xs font-bold tracking-widest text-[#ddf4a9]">TROPIC AVOKÁDA</p><h1 className="text-3xl font-bold">Rozvoz</h1>
        {user&&<p className="mt-1 text-sm text-[#d4e6d8]">{user.name} · {user.role==="owner"?"Správca":"Vodička"}</p>}
      </header>
      {error&&<p role="alert" className="text-red-700">{error}</p>}{note&&<p role="status">{note}</p>}
      {checking?<p>Overujem prihlásenie…</p>:!user?<form className={box+" space-y-3"} onSubmit={e=>{e.preventDefault();void run(login);}}>
        <h2 className="text-xl font-bold">{setup?"Nastav si vlastné heslo":"Prihlásenie"}</h2>
        <label className="block">Meno<input className={field} value={name} onChange={e=>setName(e.target.value)} autoComplete="username" required readOnly={!!setup} /></label>
        <label className="block">{setup?"Nové heslo":"Heslo"}<input className={field} type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={setup?"new-password":"current-password"} minLength={setup?14:1} maxLength={128} required /></label>
        {setup&&<p className="text-sm">Použi aspoň 14 znakov. Heslo si neskôr môžeš zmeniť.</p>}
        <button className={primary} disabled={busy}>{setup?"Aktivovať účet":"Prihlásiť sa"}</button>
      </form>:<>
        <section className={box+" space-y-4"}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">{user.role==="owner"?"Pridelené zastávky pre vodičku":"Moje zastávky"}</h2><button disabled={busy} className="underline" onClick={()=>void run(async()=>{await api("/api/vodic",{action:"logout"});setUser(null);setStops([]);setLoaded("");})}>Odhlásiť sa</button></div>
          <label className="block">Deň rozvozu<input className={field} type="date" disabled={busy} value={date} onChange={e=>{if(e.target.value)setDate(e.target.value);}} /></label>
          {routeError?<p role="alert">{routeError}</p>:loaded!==date?<p>Načítavam zastávky…</p>:<>
            <p className="font-semibold">Na naloženie: {stops.reduce((a,b)=>a+b.qty,0)} ks · {crates(stops.reduce((a,b)=>a+b.qty,0))}</p>
            {!stops.length&&<p>Na tento deň nie sú pridelené zastávky.</p>}
            {user.role==="driver"?<ol className="space-y-3">{stops.map((s,i)=><li className="rounded-lg bg-[#edf5ed] p-3" key={i}><p className="font-bold">{i+1}. {s.venue}</p>{s.address&&<p>{s.address}</p>}<p>{s.qty} ks · {crates(s.qty)}</p></li>)}</ol>:
              <form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(save);}}>
                <p className="text-sm">Zastávky sem pridelíš ručne; nepreberajú sa automaticky zo skúšobného Rozvozu.</p>
                {stops.map((s,i)=><div className="space-y-2 rounded-lg bg-[#edf5ed] p-3" key={i}>
                  <label className="block">Prevádzka<input required maxLength={100} disabled={busy} className={field} value={s.venue} onChange={e=>{const v=e.target.value;setStops(p=>p.map((x,j)=>j===i?{...x,venue:v}:x));}} /></label>
                  <label className="block">Adresa<input maxLength={180} disabled={busy} className={field} value={s.address} onChange={e=>{const v=e.target.value;setStops(p=>p.map((x,j)=>j===i?{...x,address:v}:x));}} /></label>
                  <label className="block">Počet kusov<input type="number" min={1} max={99999} required disabled={busy} className={field} value={s.qty} onChange={e=>{const v=Number(e.target.value);setStops(p=>p.map((x,j)=>j===i?{...x,qty:v}:x));}} /></label>
                  <button type="button" disabled={busy} className="underline" onClick={()=>setStops(p=>p.filter((_,j)=>j!==i))}>Odobrať z návrhu</button>
                </div>)}
                <div className="flex flex-wrap gap-3"><button type="button" disabled={busy||stops.length>=30} className="rounded-lg border border-[#adc3b6] px-3 py-2" onClick={()=>setStops(p=>[...p,{venue:"",address:"",qty:1}])}>Pridať zastávku</button><button disabled={busy} className={primary}>Uložiť pridelenie</button></div>
              </form>}
          </>}
        </section>
        <details className={box}><summary className="cursor-pointer font-bold">Zmeniť heslo</summary><form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{await api("/api/vodic",{action:"change",current,password:next});setCurrent("");setNext("");setNote("Heslo je zmenené.");});}}>
          <label className="block">Aktuálne heslo<input className={field} type="password" autoComplete="current-password" maxLength={128} required value={current} onChange={e=>setCurrent(e.target.value)} /></label>
          <label className="block">Nové heslo<input className={field} type="password" autoComplete="new-password" minLength={14} maxLength={128} required value={next} onChange={e=>setNext(e.target.value)} /></label>
          <button disabled={busy} className={primary}>Zmeniť heslo</button>
        </form></details>
      </>}
    </div>
  </main>;
}
