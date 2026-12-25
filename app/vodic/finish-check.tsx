"use client";
import {useCallback,useEffect,useId,useMemo,useRef,useState} from "react";
import {offlineDraftKeys,signatureKey} from "./offline-drafts";
import {SlideAction} from "./slide-action";
import {RideSummary} from "./ride-summary";
import type {RideActual,RideQuantity} from "../../lib/driver-ride-summary";

type State="sent"|"sending"|"review"|"missing"|"handover";
type Row=import("../../lib/driver-ride-summary").RideRow;
type Completed={completedAt:number;undelivered:string[]};
type Snapshot={rows:Row[];revision:string;completed:Completed|null;changed:boolean;quantities?:RideQuantity[]};
type Props={date:string;account:string;stops:{venue:string;qty:number;handover?:Row["handover"]}[];progress:Record<string,Exclude<State,"missing"|"handover">>|null;
  online:boolean;demo?:boolean;demoActual?:RideActual|null;rideStartedAt?:number|null};
const path="/api/vodic";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-semibold disabled:opacity-50";
export const stopAnchor=(index:number)=>"zastavka-"+(index+1);
async function request<T>(url:string,body?:object):Promise<T>{
  const res=await fetch(url,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||"Stav jazdy sa nepodarilo overiť.");
  return data as T;
}

export function FinishCheck({date,account,stops,progress,online,demo=false,demoActual,rideStartedAt}:Props){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [result,setResult]=useState<{key:string;snapshot:Snapshot}|null>(null);
  const [audit,setAudit]=useState<{revision:string;state:string}|null>(null);
  const [drafts,setDrafts]=useState<Set<string>|null>(null),[undelivered,setUndelivered]=useState<string[]>([]),[error,setError]=useState("");
  const heading=useId(),lock=useRef(false),attempted=useRef<string|null>(null),failed=useRef<string|null>(null);
  const previouslyOnline=useRef(online);
  const card=useRef<HTMLElement|null>(null),offer=useRef<string|null>(null);
  const previousList=useRef<{scope:string;allSent:boolean}|null>(null);
  const fallback:Row[]=useMemo(()=>stops.map(s=>({venue:s.venue,qty:s.qty,state:progress?.[s.venue]??(s.handover?"handover":"missing"),...(s.handover?{handover:s.handover}:{})})),[stops,progress]);
  const scope=JSON.stringify([date,account,demo]);
  const routeKey=JSON.stringify([scope,fallback.map(r=>[r.venue,r.qty,r.state,r.handover])]);
  const allSent=fallback.length>0&&fallback.every(r=>r.state==="sent");
  const saved=result?.key===routeKey?result.snapshot:null;
  const rows=saved?.rows??fallback;
  const done=saved?.completed;
  const keyFor=useCallback((venue:string)=>signatureKey(account,date,demo?"cubicon-trial":venue),[account,date,demo]);
  const flags=useCallback(async(list:Row[])=>{
    const verified=await offlineDraftKeys(list.filter(r=>r.state==="missing").map(r=>keyFor(r.venue)));
    setDrafts(verified);
    return verified;
  },[keyFor]);
  const load=useCallback(async(reveal=true)=>{
    if(lock.current)return;
    const connected=online&&navigator.onLine;
    lock.current=true;if(reveal)setOpen(true);setBusy(true);setError("");setUndelivered([]);setDrafts(null);
    if(connected)attempted.current=routeKey;
    let snapshot:Snapshot|null=null;
    try{
      if(demo)snapshot={rows:fallback,revision:"test",completed:null,changed:false,quantities:fallback.map(r=>({venue:r.venue,actual:r.state==="sent"?demoActual??null:null}))};
      else if(connected)snapshot=await request<Snapshot>(path+"?mode=finish&date="+encodeURIComponent(date));
      failed.current=null;
    }catch(e){
      failed.current=routeKey;
      setError(e instanceof Error?e.message:"Stav jazdy sa nepodarilo overiť.");
    }
    setResult(snapshot?{key:routeKey,snapshot}:null);
    try{await flags(snapshot?.rows??fallback);}
    catch{setDrafts(null);}
    finally{lock.current=false;setBusy(false);}
  },[online,routeKey,demo,demoActual,fallback,date,flags]);
  useEffect(()=>{
    // Only the transition while looking at the same route moves the screen.
    // Initial restore must not jump to a completed ride or steal keyboard focus.
    const previous=previousList.current;
    if(allSent&&previous?.scope===scope&&!previous.allSent)offer.current=routeKey;
    if(!allSent)offer.current=null;
    previousList.current={scope,allSent};
  },[allSent,scope,routeKey]);
  useEffect(()=>{
    // A saved closure can include explicitly undelivered stops, even when
    // some delivery notes still look missing. Restore it without opening the form.
    if(online&&!previouslyOnline.current&&failed.current===routeKey)attempted.current=null;
    previouslyOnline.current=online;
    if((!demo||allSent)&&online&&!busy&&navigator.onLine&&attempted.current!==routeKey)void load(false);
  },[demo,allSent,online,busy,routeKey,load]);
  const sent=rows.filter(r=>r.state==="sent").length;
  const pending=rows.some(r=>r.state==="sending"||r.state==="review");
  const missing=rows.filter(r=>r.state==="missing");
  const unsigned=rows.filter(r=>r.state==="handover");
  const compact=rows.length>0&&sent===rows.length;
  useEffect(()=>{
    if(offer.current!==routeKey||!saved||busy)return;
    offer.current=null;
    if(compact&&!done)card.current?.scrollIntoView({
      block:"nearest",behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",
    });
  },[routeKey,saved,busy,compact,done]);
  const marked=done?.undelivered??undelivered;
  const ready=!!saved&&!done&&rows.length>0&&online&&!pending&&
    missing.every(r=>!!drafts&&!drafts.has(keyFor(r.venue))&&undelivered.includes(r.venue));
  useEffect(()=>{
    if(!done||!saved||demo||!online)return;
    const revision=saved.revision,ctl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,tries=0;
    async function check(){
      try{
        const res=await fetch(path+"?"+new URLSearchParams({mode:"audit-status",date,revision}),{cache:"no-store",signal:ctl.signal});
        const data=await res.json();if(ctl.signal.aborted)return;
        if(!res.ok||!["ready","sending","sent","review"].includes(data.state))throw Error("Stav nie je dostupný");
        setAudit({revision,state:data.state});
        if(data.state==="sent"||data.state==="review")return;
      }catch{if(ctl.signal.aborted)return;}
      if(++tries<12)timer=setTimeout(()=>void check(),4000);
      else setAudit(previous=>previous?.revision===revision&&previous.state==="sent"?previous:{revision,state:"unknown"});
    }
    void check();
    return ()=>{ctl.abort();if(timer)clearTimeout(timer);};
  },[date,demo,online,done?.completedAt,saved?.revision]); // only the confirmed close revision


  async function finish(){
    if(!ready||!saved||lock.current||!navigator.onLine)return;
    lock.current=true;setBusy(true);setError("");
    try{
      if(missing.length&&(await flags(rows)).size)throw Error("V telefóne je ešte uložený podpis. Dokonči dodací list.");
      const receipt:Completed&{quantities?:RideQuantity[]}=demo?{completedAt:Date.now(),undelivered,quantities:saved.quantities}:
        await request<Completed&{quantities?:RideQuantity[]}>(path,{action:"finish",date,revision:saved.revision,undelivered});
      setResult(previous=>previous?.key===routeKey?{...previous,snapshot:{...previous.snapshot,completed:receipt,quantities:receipt.quantities??previous.snapshot.quantities}}:previous);
    }catch(e){
      setError(e instanceof Error?e.message:"Ukončenie jazdy sa nepodarilo overiť.");
      setResult(null);setUndelivered([]);
    }finally{lock.current=false;setBusy(false);}
  }
  if(!open&&!allSent&&!done){
    if(!demo&&online&&!saved&&!error)return <p role="status" className="text-sm">Overujem stav jazdy…</p>;
    if(error)return <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{error}</p>
      <button type="button" className={secondary} onClick={()=>void load(false)}>Obnoviť kontrolu</button></div>;
    return <div className="space-y-2"><p className="rounded-xl border border-[#d7e4dc] bg-[#edf1ea] px-3 py-3 text-center text-sm font-bold text-[#5b705e]">Ukončenie jazdy čaká na kontrolu</p><button type="button" className={secondary} onClick={()=>void load()}>{demo?"Skúsiť ukončenie jazdy":"Skontrolovať nedokončené zastávky"}</button></div>;
  }
  return <section ref={card} aria-labelledby={heading} className={"scroll-mt-4 space-y-3 rounded-xl border p-3 sm:p-4 "+(compact?"border-[#a7c7ae] bg-[#edf5ed]":"border-[#d7e4dc] bg-white")}>
    <h3 id={heading} className="text-lg font-bold">{done?"Jazda ukončená":compact?"Ukončenie jazdy":"Kontrola pred ukončením jazdy"}</h3>
    {demo&&<p className="text-sm font-semibold">Skúška. Ukončenie nič nezapisuje do skutočného rozvozu.</p>}
    {(busy||allSent&&online&&!saved&&!error)&&!saved&&<p role="status">Overujem dodacie listy…</p>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {!online&&<p role="status" className="rounded-lg bg-[#f3f8dc] p-2 text-sm">Bez signálu vidíš posledný načítaný stav a podpisy z tohto telefónu. Jazdu potvrdíš po pripojení.</p>}
    {saved?.changed&&<p className="rounded-lg bg-[#f3f8dc] p-2 text-sm">Po poslednom ukončení sa trasa zmenila. Skontroluj ju znova.</p>}
    {done?<RideSummary rows={rows} quantities={saved?.quantities??[]} completed={done} rideStartedAt={rideStartedAt} demo={demo}/>:<p className="text-sm">{sent} / {rows.length} dodacích listov odoslaných</p>}
    {done&&!demo&&<p className="text-sm" role="status">{audit?.revision===saved?.revision&&audit?.state==="sent"?"Interný kontrolný prehľad bol prijatý na odoslanie majiteľovi.":audit?.revision===saved?.revision&&(audit?.state==="review"||audit?.state==="unknown")?"Odoslanie interného prehľadu sa nepotvrdilo. Jazda je ukončená; skontroluj svoj Gmail.":"Interný kontrolný prehľad sa pripravuje."}</p>}
    {!rows.length&&<p className="text-sm">Na dnes nie je žiadna zastávka na ukončenie.</p>}
    {!compact&&!done&&<ul className="space-y-2">
      {rows.map(r=>{
        const local=!!drafts?.has(keyFor(r.venue));
        const declared=marked.includes(r.venue);
        const index=stops.findIndex(s=>s.venue===r.venue);
        const label=r.state==="sent"?"Dodací list odoslaný":r.state==="sending"?"E-mail sa odosiela":
          r.state==="review"?"Treba overiť odoslanie":r.state==="handover"?("Doručené podľa vodiča: "+r.handover?.delivered+" ks · chýba dodací list"):declared?"Nedoručené":
            local?"Podpis uložený v telefóne · ešte neodoslaný":"Chýba potvrdený dodací list";
        return <li key={r.venue} className="space-y-1 rounded-lg bg-[#f3f8f3] p-2.5">
          <div className="flex flex-wrap justify-between gap-1">
            <p className="font-semibold">{r.venue}</p><p className="text-sm">{r.qty} ks</p>
          </div>
          <p className={r.state==="sent"?"text-sm font-bold text-[#153b2c]":"text-sm font-semibold"}>{label}</p>
          {!done&&r.state!=="sent"&&index>=0&&<a href={"#"+stopAnchor(index)} className="inline-block text-sm underline">Prejsť na zastávku</a>}
          {!!saved&&!done&&r.state==="missing"&&!!drafts&&!local&&<label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={declared} disabled={!online||busy} onChange={event=>{
              const checked=event.target.checked;
              setUndelivered(list=>checked?[...new Set([...list,r.venue])]:list.filter(name=>name!==r.venue));
            }} /> Potvrdzujem, že sa nedoručilo
          </label>}
        </li>;
      })}
    </ul>}
        {!done&&unsigned.length>0&&<p className="dv-warning">Bez dokladu: {unsigned.length} zastávok. Zostanú na doriešenie aj po ukončení jazdy.</p>}
    {!done&&<p className="text-sm">{demo?"Skúška neodosiela žiadny e-mail.":"Po ukončení sa pripraví interný kontrolný prehľad pre majiteľa. Zákazníkom sa ďalšie doklady neposielajú."}</p>}
    {!done&&missing.length>0&&drafts===null&&!busy&&<p className="text-sm">Podpisy v tomto telefóne sa nepodarilo overiť. Pred ukončením skús obnoviť kontrolu.</p>}
    {!done&&<SlideAction label="Ukončiť jazdu" disabled={!ready} busy={busy} onConfirm={finish}/>}
    {!done&&!!saved&&sent>0&&<details className="dv-ride-all"><summary>Skontrolovať množstvá pred ukončením</summary><RideSummary rows={rows} quantities={saved.quantities??[]} demo={demo}/></details>}
    {!done&&(!compact||!saved||error)&&<div className="flex flex-wrap gap-2">
      <button type="button" className={secondary} disabled={busy} onClick={()=>void load()}>Obnoviť kontrolu</button>
      {!allSent&&<button type="button" className={secondary} disabled={busy} onClick={()=>setOpen(false)}>Zavrieť prehľad</button>}
    </div>}
  </section>;
}
