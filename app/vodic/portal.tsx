"use client";
import { useEffect, useRef, useState } from "react";
import TropikLogo from "../_components/TropikLogo";
import { AddonForm } from "./addon-form";
import {FinishCheck,stopAnchor} from "./finish-check";
import {purgeOfflineDrafts,signatureKey} from "./offline-drafts";
import { OwnerPeriod } from "./owner-period";
import { OwnerBilling } from "./owner-billing";
import { OwnerStock } from "./owner-stock";
import { OwnerMissing } from "./owner-missing";
import { OwnerDaily } from "./owner-daily";
import { RouteOverview } from "./route-overview";
import { RouteSignature } from "./test-signature";
import { SlideAction } from "./slide-action";
import { DriverNotifications } from "./driver-notifications";
import { withDeadline } from "./request-deadline";
import { pendingConfirmationVenues,reconcileConfirmedRoute,type RouteProgress } from "./route-progress-sync";
type Session={name:string;role:"owner"|"driver"};
type Stop={venue:string;address:string;qty:number;orderWriteoff?:number;extraQty?:number;extraFree?:number};
type Progress=RouteProgress;
type RouteSnapshot={date:string;stops:Stop[];closed:boolean;progress:Progress|null;orders:number|undefined;rideStartedAt?:number|null};
const emptyStops:Stop[]=[];
const rideTime=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",hour:"2-digit",minute:"2-digit"});

const box="rounded-2xl border border-[#d7e4dc] bg-white p-5";
const field="w-full rounded-lg border border-[#adc3b6] bg-white px-3 py-2 text-[#172b25]";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const day=(delta=0)=>{
  const present=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Bratislava"}).format(new Date());
  return new Date(Date.parse(present+"T00:00:00Z")+delta*86400000).toISOString().slice(0,10);
};
function crates(n:number){const c=Math.floor(n/18),r=n%18;return c?c+" "+(c===1?"bedňa":c<=4?"bedne":"bední")+(r?" + "+r+" ks":""):n+" ks";}
const testStop:Stop={venue:"EDOKIN Cubicon",address:"Staré Grunty 24, Bratislava",qty:30};
function qtyText(n:number){return n+" ks"+(n>=18?" · "+crates(n):"");}
const stopStatus={
  sent:{label:"Odoslané",color:"bg-[#dceee0] text-[#234735]"},
  sending:{label:"Odosiela sa",color:"bg-[#eef0e9] text-[#3d5448]"},
  review:{label:"Na overenie",color:"bg-[#fff1d2] text-[#614519]"},
} as const;
export function StopList({stops,test=false,progress,controls}:{stops:Stop[];test?:boolean;progress?:Progress|null;controls?:(stop:Stop)=>React.ReactNode}){
  const [expanded,setExpanded]=useState<string|null>(null);
  const [completedOpen,setCompletedOpen]=useState(false);
  // A collapsed stop keeps its signature component after first open, preserving
  // any in-progress fields and the local draft while another stop is open.
  const [visited,setVisited]=useState<ReadonlySet<string>>(()=>new Set());
  const [jump,setJump]=useState<{id:string}|null>(null);
  const lastHash=useRef<string|null>(null);
  useEffect(()=>{
    function reveal(hash:string){
      const id=hash.slice(1);
      const stop=stops.find((_,i)=>id===stopAnchor(i));
      if(!stop)return false;
      if(progress?.[stop.venue]==="sent")setCompletedOpen(true);
      setExpanded(stop.venue);
      setVisited(previous=>previous.has(stop.venue)?previous:new Set([...previous,stop.venue]));
      setJump({id});
      return true;
    }
    function onHash(){
      const hash=window.location.hash;
      if(lastHash.current===hash)return;
      lastHash.current=hash;
      reveal(hash);
    }
    function onLink(e:MouseEvent){
      if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||!(e.target instanceof Element))return;
      const link=e.target.closest('a[href^="#zastavka-"]');
      const hash=link?.getAttribute("href");
      // FinishCheck links both scroll and reveal a collapsed destination. Handle
      // clicks directly as well as native fragments so repeated jumps work.
      if(hash&&reveal(hash))e.preventDefault();
    }
    onHash();
    window.addEventListener("hashchange",onHash);
    document.addEventListener("click",onLink);
    return ()=>{window.removeEventListener("hashchange",onHash);document.removeEventListener("click",onLink);};
  },[stops,progress]);
  useEffect(()=>{
    if(!jump)return;
    const target=document.getElementById(jump.id);
    target?.querySelector("button")?.focus({preventScroll:true});
    target?.scrollIntoView({block:"start"});
  },[jump]);
  function toggle(venue:string){
    setExpanded(previous=>previous===venue?null:venue);
    setVisited(previous=>previous.has(venue)?previous:new Set([...previous,venue]));
  }
  const indexed=stops.map((stop,index)=>({stop,index}));
  const unfinished=indexed.filter(({stop})=>progress?.[stop.venue]!=="sent");
  const completed=indexed.filter(({stop})=>progress?.[stop.venue]==="sent");
  const row=({stop:s,index:i}:typeof indexed[number])=>{
    const id=stopAnchor(i),open=expanded===s.venue;
    const state=progress?.[s.venue];
    const badge=state?stopStatus[state]:null;
    return <li id={id} className="scroll-mt-4" key={s.venue}>
      <button type="button" id={id+"-row"} aria-expanded={open} aria-controls={id+"-detail"} onClick={()=>toggle(s.venue)}
        className="flex min-h-11 w-full items-center gap-2 rounded-sm px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-[#426c52]">
        <span className="min-w-0 flex-1 break-words font-semibold leading-snug">{s.venue}</span>
        {test&&<span className="shrink-0 rounded-full bg-[#ddf4a9] px-2 py-1 text-[11px] font-bold text-[#153b2c]">TEST</span>}
        {badge&&<span className={"shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold "+badge.color}>{badge.label}</span>}
        <svg aria-hidden="true" className={"h-4 w-4 shrink-0 text-[#4b6155]"+(open?" rotate-180":"")} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 6 4.5 4.5L12.5 6"/></svg>
      </button>
      <div id={id+"-detail"} aria-labelledby={id+"-row"} role="region" hidden={!open}>
        {visited.has(s.venue)&&<div className="space-y-1 border-t border-[#d7e4dc] bg-[#edf5ed] p-3 text-sm">
          {s.address&&<p>{s.address}</p>}<p className="font-semibold">{qtyText(s.qty)}</p>
          {!!s.extraQty&&<p className="font-semibold">Doobjednané: +{s.extraQty} ks <span className="font-normal">· Pôvodne {s.qty-s.extraQty} ks</span></p>}
          {!!s.orderWriteoff&&<p>Odpis z objednávky: {s.orderWriteoff} ks</p>}
          {!!s.extraFree&&<p>Z toho grátis: {s.extraFree} ks</p>}
          {controls?.(s)}
        </div>}
      </div>
    </li>;
  };
  return <section aria-label="Zastávky rozvozu" className="space-y-3">
    <section aria-labelledby="treba-rozviezt" className="rounded-2xl border-2 border-[#64865e] bg-[#edf6e8]">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h3 id="treba-rozviezt" className="text-xl font-extrabold leading-tight text-[#183b2c]">Treba rozviezť</h3>
        <span className="min-w-9 rounded-full bg-[#153b2c] px-2.5 py-1 text-center text-base font-bold tabular-nums text-white"
          aria-label={unfinished.length+" zastávok treba vybaviť"}>{unfinished.length}</span>
      </div>
      {!!unfinished.length&&<ol className="divide-y divide-[#c5d9c6] border-t border-[#b3cdb3] bg-white/80">{unfinished.map(row)}</ol>}
      {!unfinished.length&&<p className="border-t border-[#b3cdb3] px-4 py-3 text-sm text-[#36513f]">
        {completed.length?"Všetky zastávky sú vybavené.":"Na tento deň zatiaľ nie sú objednávky."}
      </p>}
    </section>
    {!!stops.length&&<p className="px-1 text-sm font-medium text-[#415b4d]">Celá trasa: {qtyText(stops.reduce((a,b)=>a+b.qty,0))}</p>}
    {!!completed.length&&<div className="rounded-xl border border-[#d7e4dc] bg-[#f7faf6]">
      <button type="button" aria-expanded={completedOpen} aria-controls="completed-stops" onClick={()=>setCompletedOpen(v=>!v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left font-semibold">
        Dokončené ({completed.length})
        <svg aria-hidden="true" className={"h-4 w-4 shrink-0"+(completedOpen?" rotate-180":"")} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 6 4.5 4.5L12.5 6"/></svg>
      </button>
      <div id="completed-stops" hidden={!completedOpen}>
        {completedOpen&&<ol className="divide-y divide-[#d7e4dc] border-t border-[#d7e4dc]">{completed.map(row)}</ol>}
      </div>
    </div>}
  </section>;
}
async function api(url="/api/vodic",payload?:unknown){
  const res=await fetch(url,{cache:"no-store",...(payload?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)}:{})});
  const p=await res.json();if(!res.ok)throw Error(p.error||"Akciu sa nepodarilo dokončiť.");return p;
}
export default function DriverPortal(){
  const [user,setUser]=useState<Session|null>(null),[checking,setChecking]=useState(true),[name,setName]=useState(""),[password,setPassword]=useState("");
  const [online,setOnline]=useState(true);
  const [menu,setMenu]=useState(false),[overview,setOverview]=useState<"daily"|"period"|"billing"|"stock"|"missing"|null>(null);
  const [demo,setDemo]=useState(false),[testSent,setTestSent]=useState(false),[testStarted,setTestStarted]=useState(false);
  const [setup,setSetup]=useState(""),[date,setDate]=useState(()=>day()),[refresh,setRefresh]=useState(0);
  const [route,setRoute]=useState<RouteSnapshot|null>(null);
  const {stops,closed,progress,orders}=route??{stops:emptyStops,closed:false,progress:null,orders:undefined};
  const loaded=route?.date;
  const [sendWatch,setSendWatch]=useState<{account:string;date:string;venues:string[]}|null>(null);
  const watchKey=route&&route.date===date&&route.closed&&date===day()&&user&&!demo?
    JSON.stringify(pendingConfirmationVenues(route,sendWatch?.account===user.name&&sendWatch.date===date?sendWatch.venues:[])):"[]";
  useEffect(()=>{
    const venues=JSON.parse(watchKey) as string[];
    if(!user||!online||!venues.length)return;
    let cancelled=false,running=false,remaining=18;
    let timer:number|undefined;
    const canRead=()=>document.visibilityState!=="hidden"&&navigator.onLine;
    function schedule(delay:number){
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>{timer=undefined;void read();},delay);
    }
    function resume(){
      if(!canRead())return;
      remaining=18;
      if(!running)schedule(0);
    }
    async function read(){
      if(cancelled||running||!canRead()||remaining<=0)return;
      running=true;remaining--;
      try{
        const payload=await withDeadline(9000,async signal=>{
          const response=await fetch("/api/vodic?"+new URLSearchParams({mode:"route",date,sync:String(Date.now())}),
            {cache:"no-store",signal});
          if(!response.ok)throw Error("Read unavailable");
          return await response.json() as unknown;
        });
        if(!cancelled)setRoute(previous=>reconcileConfirmedRoute(previous,payload,date,venues));
      }catch{ /* Keep the last known state; a failed check never sends mail. */ }
      finally{
        running=false;
        if(!cancelled&&remaining>0&&canRead())schedule(4000);
      }
    }
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("pageshow",resume);
    schedule(1100);
    return ()=>{
      cancelled=true;window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("pageshow",resume);
    };
  },[user,date,online,watchKey]);
  const startRequired=!!route&&route.date===date&&date===day()&&route.closed&&stops.length>0&&route.rideStartedAt===null&&online;
  const [starting,setStarting]=useState(false);
  const [startError,setStartError]=useState("");
  const startLock=useRef(false);

  const [addonNotice,setAddonNotice]=useState<{date:string;text:string;venue:string;total:number}|null>(null);
  const [routeError,setRouteError]=useState(""),[error,setError]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
  const [current,setCurrent]=useState(""),[next,setNext]=useState("");
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine);
    update();
    window.addEventListener("online",update);
    window.addEventListener("offline",update);
    void purgeOfflineDrafts().catch(()=>{});
    return ()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};
  },[]);
  useEffect(()=>{
    setDemo(new URLSearchParams(location.search).get("skuska")==="dnes");
    const q=new URLSearchParams(location.hash.slice(1));
    if(q.has("setup")&&q.has("user")){
      setSetup(q.get("setup")||"");setName(q.get("user")||"");history.replaceState(null,"",location.pathname);
      setChecking(false);return;
    }
    void api("/api/vodic?mode=session").then(setUser).catch(()=>{}).finally(()=>setChecking(false));
  },[]);
  useEffect(()=>{
    if(!user||demo)return;
    const c=new AbortController();
    setRouteError("");setNote("");
    fetch("/api/vodic?mode=route&date="+encodeURIComponent(date),{cache:"no-store",signal:c.signal}).then(async res=>{
      const p=await res.json();if(!res.ok)throw Error(p.error);
      if(p.date!==date||!Array.isArray(p.stops)||typeof p.closed!=="boolean")throw Error("Neplatný deň rozvozu.");
      if(!c.signal.aborted)setRoute(previous=>{
        let progress:Progress|null=p.progress&&typeof p.progress==="object"?{...p.progress}:null;
        // A slow route read must not undo an already acknowledged send.
        if(previous?.date===date&&previous.progress){
          for(const [venue,state] of Object.entries(previous.progress))
            if(state==="sent"&&p.stops.some((stop:Stop)=>stop.venue===venue)){
              progress??={};progress[venue]="sent";
            }
        }
        const serverStart=typeof p.rideStartedAt==="number"&&Number.isFinite(p.rideStartedAt)&&p.rideStartedAt>0
          ?p.rideStartedAt:p.rideStartedAt===null?null:undefined;
        const rideStartedAt=previous?.date===date&&typeof previous.rideStartedAt==="number"
          ?previous.rideStartedAt:serverStart;
        return {date,stops:p.stops,closed:p.closed,progress,rideStartedAt,
          orders:typeof p.orderCount==="number"?p.orderCount:undefined};
      });
    }).catch(e=>{if(!c.signal.aborted)setRouteError(e.message);});
    return ()=>c.abort();
  },[user,date,refresh,demo]);
  async function start(){
    if(!startRequired||!navigator.onLine||startLock.current)return;
    startLock.current=true;setStarting(true);setStartError("");
    try{
      const data=await api("/api/vodic",{action:"start",date});
      if(typeof data.startedAt!=="number"||!Number.isFinite(data.startedAt)||data.startedAt<=0)
        throw Error("Začiatok jazdy sa nepodarilo overiť.");
      setRoute(previous=>previous?.date===date?{...previous,rideStartedAt:data.startedAt}:previous);
    }catch(e){setStartError(e instanceof Error?e.message:"Jazdu sa nepodarilo začať.");}
    finally{startLock.current=false;setStarting(false);}
  }
  async function run(work:()=>Promise<void>){
    setBusy(true);setError("");setNote("");
    try{await work();}catch(e){setError(e instanceof Error?e.message:"Niečo sa nepodarilo.");}finally{setBusy(false);}
  }
  async function login(){
    await api("/api/vodic",setup?{action:"activate",name,token:setup,password}:{action:"login",name,password});
    setPassword("");setSetup("");setUser(await api("/api/vodic?mode=session"));
  }
  return <main className="min-h-screen bg-[#f3f8f3] px-4 py-8 text-[#172b25]">
    <div className="mx-auto max-w-xl space-y-4">
      <header className="relative rounded-2xl bg-[#153b2c] p-5 text-white">
        <TropikLogo className="mb-1.5 block h-auto w-36 max-w-[65%]" /><h1 className="text-3xl font-bold">Rozvoz</h1>
        {user&&<p className="mt-1 text-sm text-[#d4e6d8]">{user.name} · {user.role==="owner"?"Správca":"Vodička"}</p>}
        {user?.role==="owner"&&!demo&&<div className="absolute right-4 top-4 z-10" onKeyDown={e=>{if(e.key==="Escape")setMenu(false);}}>
          <button type="button" aria-label="Menu správcu" aria-expanded={menu} aria-controls="owner-nav"
            className="ml-auto grid h-11 w-11 place-items-center rounded-lg border border-[#acc8b6]" onClick={()=>setMenu(m=>!m)}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
          {menu&&<nav id="owner-nav" aria-label="Správca" className="mt-2 grid min-w-44 gap-1 rounded-xl border border-[#d7e4dc] bg-white p-2 text-[#172b25] shadow-lg">
            <a className="rounded-lg bg-[#edf5ed] px-3 py-2 text-left font-bold" href="/vodic/admin">Riadiaci panel 2.0</a>
            <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold hover:bg-[#edf5ed]" onClick={()=>{setOverview(null);setMenu(false);}}>Rozvoz</button>
            <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold hover:bg-[#edf5ed]" onClick={()=>{setOverview("daily");setMenu(false);}}>Denný prehľad</button>
            <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold hover:bg-[#edf5ed]" onClick={()=>{setOverview("period");setMenu(false);}}>Týždeň a mesiac</button>
            <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold hover:bg-[#edf5ed]" onClick={()=>{setOverview("billing");setMenu(false);}}>Doklady na fakturáciu</button>
            <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold hover:bg-[#edf5ed]" onClick={()=>{setOverview("stock");setMenu(false);}}>Sklad</button>
            <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold hover:bg-[#edf5ed]" onClick={()=>{setOverview("missing");setMenu(false);}}>Kontrola objednávok</button>
          </nav>}
        </div>}
      </header>
      {error&&<p role="alert" className="text-red-700">{error}</p>}{note&&<p role="status">{note}</p>}
      {checking?<p>Overujem prihlásenie…</p>:!user?<form className={box+" space-y-3"} onSubmit={e=>{e.preventDefault();void run(login);}}>
        <h2 className="text-xl font-bold">{setup?"Nastav si vlastné heslo":"Prihlásenie"}</h2>
        <label className="block">Meno<input className={field} value={name} onChange={e=>setName(e.target.value)} autoComplete="username" required readOnly={!!setup} /></label>
        <label className="block">{setup?"Nové heslo":"Heslo"}<input className={field} type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={setup?"new-password":"current-password"} minLength={setup?14:1} maxLength={128} required /></label>
        {setup&&<p className="text-sm">Použi aspoň 14 znakov. Heslo si neskôr môžeš zmeniť.</p>}
        <button className={primary} disabled={busy}>{setup?"Aktivovať účet":"Prihlásiť sa"}</button>
      </form>:<>
        {overview&&user.role==="owner"&&!demo&&<>
          {overview==="daily"&&<>
            <OwnerMissing today={day()} online={online} compact/>
            <OwnerDaily today={day()} online={online}/>
          </>}
          {overview==="period"&&<OwnerPeriod today={day()} online={online}/>}
          {overview==="billing"&&<OwnerBilling today={day()} online={online}/>}
          {overview==="stock"&&<OwnerStock today={day()} online={online}/>}
          {overview==="missing"&&<OwnerMissing today={day()} online={online}/>}
        </>}
        <div hidden={!!overview&&user.role==="owner"&&!demo} className="space-y-4">
        <section className={box+" space-y-4"}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">{demo?"Dnešný skúšobný rozvoz":date===day()?"Dnešný rozvoz":"Rozvoz na vybraný deň"}</h2><button disabled={busy} className="underline" onClick={()=>void run(async()=>{await api("/api/vodic",{action:"logout"});await purgeOfflineDrafts(user.name).catch(()=>{});setUser(null);setOverview(null);setMenu(false);setAddonNotice(null);setRoute(null);setSendWatch(null);setTestStarted(false);setTestSent(false);setStartError("");})}>Odhlásiť sa</button></div>
          {!demo&&online&&<DriverNotifications key={user.name}/>}
          {demo?<div className="space-y-4">
            <RouteOverview venues={[testStop.venue]} done={testSent?1:0} orderCount={1} />
            <p className="rounded-lg border border-[#d1dca2] bg-[#f3f8dc] p-3 text-sm">Skúška na dnes ({new Intl.DateTimeFormat("sk-SK").format(new Date(day()+"T12:00:00Z"))}). Táto zastávka sa nepočíta do skutočných objednávok.</p>
            {!testStarted?<section className="space-y-2 rounded-xl border border-[#64865e] bg-[#edf6e8] p-4">
              <h3 className="text-xl font-bold">Pripravené na jazdu</h3>
              <p className="text-sm">1 skúšobná zastávka · {qtyText(testStop.qty)}</p>
              <SlideAction label="Začať jazdu" onConfirm={()=>setTestStarted(true)} />
            </section>:<>
            <StopList key={"test|"+user.name} stops={[testStop]} test progress={testSent?{[testStop.venue]:"sent"}:{}} controls={()=>user.role==="owner"?<RouteSignature key={user.name+"|"+day()+"|test"} localKey={signatureKey(user.name,day(),"cubicon-trial")}
              online={online} onState={s=>{if(s==="sent")setTestSent(true);}} />:null} />
            <FinishCheck date={day()} account={user.name} stops={[testStop]} progress={testSent?{[testStop.venue]:"sent"}:{}} online={online} demo />
            </>}
            <a href="/vodic" className="inline-block text-sm font-semibold underline">Prejsť na skutočný rozvoz</a>
          </div>:<>
            <label className="block">Deň rozvozu<input className={field} type="date" disabled={busy||!online} min={day()} max={day(14)} value={date} onChange={e=>{if(e.target.value)setDate(e.target.value);}} /></label>
            <div className="flex flex-wrap gap-3 text-sm">
              <button type="button" className="rounded-lg border border-[#adc3b6] px-3 py-2" disabled={!online} onClick={()=>setDate(day())}>Dnes</button>
              <button type="button" className="rounded-lg border border-[#adc3b6] px-3 py-2" disabled={!online} onClick={()=>setDate(day(1))}>Zajtra</button>
              <button type="button" className="rounded-lg border border-[#adc3b6] px-3 py-2" disabled={!online} onClick={()=>setRefresh(x=>x+1)}>Obnoviť</button>
            </div>
            {loaded!==date?(routeError?<p role="alert">Objednávky sa nepodarilo načítať. Po pripojení skús Obnoviť.</p>:<p>Načítavam objednávky…</p>):<>
              {(!online||routeError)&&<p role="status" className="rounded-lg bg-[#f3f8dc] p-3 text-sm">Zobrazuje sa posledná načítaná trasa. Podpisy môžeš uložiť aj bez signálu.</p>}
              <p className="text-sm">{closed?"Zoznam uzavretý o 06:00.":"Predbežný zoznam. Objednávky sa uzatvárajú o 06:00 v deň rozvozu."}</p>
              <RouteOverview venues={stops.map(s=>s.venue)}
                done={closed&&date===day()&&progress?Object.values(progress).filter(s=>s==="sent").length:undefined}
                remaining={progress?stops.filter(s=>progress[s.venue]!=="sent").map(s=>s.venue):undefined}
                orderCount={orders} />
              {closed&&date===day()&&progress===null&&<p className="text-sm">Stav odoslania sa nepodarilo načítať. Pri zastávke ho môžeš overiť.</p>}
              {startRequired?<section aria-labelledby="ride-start" className="space-y-3 rounded-2xl border-2 border-[#64865e] bg-[#edf6e8] p-4">
                <h3 id="ride-start" className="text-xl font-extrabold text-[#183b2c]">Pripravené na jazdu</h3>
                <p className="text-sm font-semibold">Celá trasa: {qtyText(stops.reduce((sum,stop)=>sum+stop.qty,0))}</p>
                <SlideAction label="Začať jazdu" onConfirm={start} busy={starting} disabled={!online} />
                {startError&&<p role="alert" className="text-sm text-red-800">{startError}</p>}
              </section>:<>
              {closed&&date===day()&&typeof route?.rideStartedAt==="number"&&
                <p className="text-sm font-semibold text-[#415b4d]">Jazda začala o {rideTime.format(route.rideStartedAt)}.</p>}
              {closed&&date===day()&&!!stops.length&&route?.rideStartedAt===undefined&&
                <p className="text-sm text-[#415b4d]">Začiatok jazdy sa nepodarilo overiť. Trasu môžeš naďalej používať.</p>}
              <StopList key={"stops|"+user.name+"|"+date} stops={stops} progress={progress} controls={s=>closed&&date===day()?<RouteSignature
                key={user.name+"|"+date+"|"+s.venue} stop={{date,venue:s.venue,ordered:s.qty,plannedFree:s.extraFree??0,orderWriteoff:s.orderWriteoff}} initial={progress?.[s.venue]}
                localKey={signatureKey(user.name,date,s.venue)} online={online}
                onSendStarted={()=>setSendWatch(previous=>{
                  const venues=previous?.date===date&&previous.account===user.name?previous.venues:[];
                  return venues.includes(s.venue)?previous:{account:user.name,date,venues:[...venues,s.venue]};
                })}
                onSendRejected={()=>setSendWatch(previous=>previous?.date===date&&previous.account===user.name?
                  {...previous,venues:previous.venues.filter(venue=>venue!==s.venue)}:previous)}
                onState={state=>{if(state!=="ready")setRoute(previous=>previous?.date!==date||previous.progress?.[s.venue]==="sent"?previous:
                  {...previous,progress:{...previous.progress,[s.venue]:state}});}} />:null} />
              {closed&&date===day()&&stops.length>0&&<FinishCheck key={"finish|"+user.name+"|"+date} date={date} account={user.name}
                stops={stops} progress={progress} online={online} />}
              </>}
              {addonNotice?.date===date&&<p role="status" className="rounded-lg bg-[#edf5ed] p-3 text-sm font-semibold">
                {stops.some(stop=>stop.venue===addonNotice.venue&&stop.qty>=addonNotice.total)?addonNotice.text:
                  routeError?"Doobjednávka je uložená. Obnov rozvoz, aby sa zobrazila.":"Doobjednávka je uložená. Obnovujem trasu…"}
              </p>}
              {online&&closed&&date===day()&&<AddonForm key={date} date={date} onAdded={result=>{
                setAddonNotice({date,venue:result.venue,total:result.total,text:`${result.venue}: pridaných +${result.added} ks${result.addedFree?` (z toho ${result.addedFree} grátis)`:""}. Celkom ${result.total} ks.`});
                setRefresh(n=>n+1);
              }} />}
            </>}
          </>}
        </section>
        <details className={box}><summary className="cursor-pointer font-bold">Zmeniť heslo</summary><form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{await api("/api/vodic",{action:"change",current,password:next});setCurrent("");setNext("");setNote("Heslo je zmenené.");});}}>
          <label className="block">Aktuálne heslo<input className={field} type="password" autoComplete="current-password" maxLength={128} required value={current} onChange={e=>setCurrent(e.target.value)} /></label>
          <label className="block">Nové heslo<input className={field} type="password" autoComplete="new-password" minLength={14} maxLength={128} required value={next} onChange={e=>setNext(e.target.value)} /></label>
          <button disabled={busy} className={primary}>Zmeniť heslo</button>
        </form></details>
        </div>
      </>}
    </div>
  </main>;
}
