"use client";
import {useEffect,useRef,useState} from "react";
type Kind="opening"|"incoming";
type Receipt={qty:number;at:number;request:string;voided:boolean};
type Stock={date:string;opening:number|null;incoming:number;revision:string|null;receipts:Receipt[];delivered:number|null;
  free:number|null;physical:number|null;plan:number|null;closed:boolean|null;reserved:number|null;issues:number|null;bounded:boolean;
  available:number|null;shortage:number|null;tomorrow:string;nextPlan:number|null;nextShortage:number|null};
const light="rounded-xl border border-[#d7e4dc] bg-white p-3";
const subtle="rounded-lg border border-[#adc3b6] bg-white px-2.5 py-2 text-sm font-bold disabled:opacity-50";
const primary="rounded-lg bg-[#153b2c] px-3 py-2 text-sm font-bold text-white disabled:opacity-50";
const n=new Intl.NumberFormat("sk-SK");
const time=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",hour:"2-digit",minute:"2-digit"});
const date=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava"});
const pieces=(x:number|null)=>x===null?"—":n.format(x)+" ks";
function Metric({title,value,note}:{title:string;value:number|null;note:string}){
  return <div className={light}><dt className="text-sm font-bold">{title}</dt><dd className="text-xl font-bold tabular-nums">{pieces(value)}</dd>
    <dd className="text-xs text-[#415b4d]">{note}</dd></div>;
}

export function OwnerStock({today,online}:{today:string;online:boolean}){
  const [stock,setStock]=useState<Stock|null>(null),[rev,setRev]=useState(0),[kind,setKind]=useState<Kind|null>(null);
  const [qty,setQty]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[saved,setSaved]=useState("");
  const [error,setError]=useState(""),[voiding,setVoiding]=useState<string|null>(null);
  const attempt=useRef<{request:string;key:string}|null>(null);
  useEffect(()=>{
    if(!online)return;
    const c=new AbortController();
    fetch("/api/vodic-sklad?"+new URLSearchParams({date:today}),{cache:"no-store",signal:c.signal}).then(async res=>{
      const p=await res.json();if(!res.ok)throw Error(p.error||"Stav skladu sa nepodarilo načítať.");
      if(!c.signal.aborted){setStock(p);setError("");}
    }).catch(e=>{if(!c.signal.aborted){setStock(null);setError(e.message);}});
    return ()=>c.abort();
  },[today,online,rev]);
  const active=stock?.date===today?stock:null;
  const parsed=/^\d+$/.test(qty)?Number(qty):NaN;
  function edit(type:Kind){
    setVoiding(null);setKind(type);setConfirmed(false);setQty(type==="opening"&&active?.opening!=null?String(active.opening):"");setError("");setSaved("");
  }
  async function submit(action:{kind:Kind;qty:number}|{kind:"void";target:string}){
    if(!active||!online||busy)return;
    setBusy(true);setError("");setSaved("");
    try{
      const k=JSON.stringify([active.date,action,active.revision]);
      if(attempt.current?.key!==k)attempt.current={key:k,request:crypto.randomUUID()};
      const r=await fetch("/api/vodic-sklad",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({date:active.date,...action,revision:active.revision,request:attempt.current.request})});
      const p=await r.json();if(!r.ok)throw Error(p.error||"Zápis sa nepodarilo uložiť.");
      attempt.current=null;setKind(null);setVoiding(null);setStock(null);
      setSaved(action.kind==="void"?"Príjem bol zrušený.":action.kind==="opening"?"Ranný stav uložený.":"Príjem "+pieces(action.qty)+" je zaevidovaný.");
      setRev(r=>r+1);
    }catch(e){setError(e instanceof Error?e.message:"Stav zápisu sa nepodarilo overiť. Pred ďalším zápisom obnov sklad.");}
    finally{setBusy(false);}
  }
  async function save(){
    if(!kind||!Number.isSafeInteger(parsed)||parsed<0||parsed>1_000_000||
      (kind==="opening"&&!confirmed)||(kind==="incoming"&&parsed===0))return;
    await submit({kind,qty:parsed});
  }
  return <section aria-labelledby="owner-stock-title" className="space-y-4 rounded-2xl bg-[#e8f1e9] p-4">
    <div><p className="text-xs font-bold tracking-widest text-[#415b4d]">LEN PRE SPRÁVCU</p><h2 id="owner-stock-title" className="text-2xl font-bold">Sklad</h2>
      <p className="text-sm">Dnes · {date.format(new Date(today+"T12:00:00Z"))}</p></div>
    <div className="flex flex-wrap gap-2">
      {active&&<button type="button" className={subtle} disabled={!online||busy} onClick={()=>edit("opening")}>
        {active.opening===null?"Zadať ranný stav":"Opraviť ranný stav"}
      </button>}
      {active&&active.opening!==null&&<button type="button" className={primary} disabled={!online||busy} onClick={()=>edit("incoming")}>+ Pridať príjem</button>}
      <button type="button" className={subtle} disabled={!online||busy} onClick={()=>{setError("");setSaved("");setKind(null);setVoiding(null);setStock(null);setRev(x=>x+1);}}>Obnoviť</button>
    </div>
    {!online&&<p role="status" className={light+" text-sm"}>Bez signálu. Sklad sa obnoví po pripojení.</p>}
    {error&&<p role="alert" className={light+" text-sm text-red-800"}>{error}</p>}
    {saved&&<p role="status" className={light+" text-sm"}>{saved}</p>}
    {!active&&!error&&online&&<p role="status">Načítavam sklad…</p>}
    {active&&<>
      {active.opening===null&&<p className={light+" text-sm"}>Ranný stav ešte nie je zadaný. Zadaj fyzické množstvo na začiatku dňa pred prvým príjmom a výdajom. Ak bol sklad prázdny, zadaj 0.</p>}
      {kind&&<form className={light+" space-y-3"} onSubmit={e=>{e.preventDefault();void save();}}>
        <label className="grid gap-1 text-sm font-bold">{kind==="opening"?"Ranný stav v kusoch":"Prijaté kusy"}
          <input type="number" inputMode="numeric" min={kind==="opening"?0:1} max={1_000_000} step={1} required value={qty}
            disabled={!online||busy} onChange={e=>{setQty(e.target.value);setConfirmed(false);}}
            className="w-full rounded-lg border border-[#adc3b6] p-2 text-base" />
        </label>
        {kind==="opening"&&<label className="flex gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={confirmed} disabled={!online||busy} onChange={e=>setConfirmed(e.target.checked)}/>
          Potvrdzujem, že ide o stav pred dnešnými príjmami a rozvozom, nie o aktuálny zostatok.
        </label>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primary} disabled={!online||busy||!Number.isSafeInteger(parsed)||parsed<0||parsed>1_000_000||
            (kind==="opening"&&!confirmed)||(kind==="incoming"&&parsed===0)}>{busy?"Ukladám…":"Uložiť"}</button>
          <button type="button" className={subtle} disabled={busy} onClick={()=>setKind(null)}>Zrušiť</button>
        </div>
      </form>}
      <dl className="grid grid-cols-2 gap-2">
        <Metric title="Ranný stav" value={active.opening} note="Východiskové množstvo pred príjmami a rozvozom"/>
        <Metric title="Dnešný príjem" value={active.incoming} note="Ručne zaevidované kusy"/>
        <Metric title="Potvrdený výdaj" value={active.delivered} note={active.free===null?"Bez potvrdených údajov":pieces(active.free)+" z toho grátis"}/>
        <Metric title="Zostatok podľa dokladov" value={active.physical} note="Ranný stav + príjem − potvrdený výdaj"/>
        <Metric title="Dnešná rezerva" value={active.reserved} note={active.plan===null?"Plán nie je dostupný":"Plán "+pieces(active.plan)+" mínus potvrdené po prevádzkach"}/>
        <Metric title="Voľné na doobjednávky" value={active.available} note={active.shortage===null?"Zatiaľ sa nedá bezpečne vypočítať":
          active.shortage>0?"Dnes chýba "+pieces(active.shortage):"Po odpočítaní dnešnej rezervy"}/>
      </dl>
      {active.closed===false&&<p className={light+" text-sm"}>Dnešná rezerva je pred uzávierkou predbežná.</p>}
      {active.physical!==null&&active.physical<0&&<p role="status" className={light+" text-sm"}>Zostatok vychádza záporný. Skontroluj ranný stav a zaevidované príjmy.</p>}
      {((active.issues??0)>0||active.bounded)&&<p role="status" className={light+" text-sm"}>Nie všetky doklady sa dajú jednoznačne započítať. Zostatok je len podľa potvrdených dokladov a voľné množstvo sa nezobrazuje.</p>}
      {active.delivered===null&&<p role="status" className={light+" text-sm"}>Dodacie listy sa nepodarilo načítať. Výdaj ani voľné množstvo nie sú overené.</p>}
      {active.plan===null&&<p role="status" className={light+" text-sm"}>Dnešný plán sa nepodarilo načítať. Voľné množstvo nie je overené.</p>}
      <div className={light+" space-y-1"}><h3 className="font-bold">Zajtra · {date.format(new Date(active.tomorrow+"T12:00:00Z"))}</h3>
        <p className="text-sm">Predbežne objednané: <strong>{pieces(active.nextPlan)}</strong>.</p>
        <p className="text-xs text-[#415b4d]">{active.nextShortage===null?"Pokrytie nevieme zatiaľ overiť.":active.nextShortage===0?
          "Dnešný predpokladaný zostatok pokrýva terajší plán.":"Z dnešného zostatku by chýbalo "+pieces(active.nextShortage)+". Zajtrajší príjem sa sem ešte nezapočítava."}</p>
      </div>
      {!!active.receipts.length&&<details className={light}><summary className="cursor-pointer font-bold">Dnešné príjmy ({active.receipts.length})</summary>
        <ul className="mt-2 space-y-3 text-sm">{active.receipts.map(e=><li key={e.request} className="space-y-2 border-t border-[#d7e4dc] pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>{time.format(e.at)} · +{pieces(e.qty)}{e.voided?" · zrušený":""}</p>
            {!e.voided&&voiding!==e.request&&<button type="button" className={subtle} disabled={!online||busy}
              onClick={()=>{setKind(null);setVoiding(e.request);}}>Zrušiť príjem</button>}
          </div>
          {voiding===e.request&&<div className="space-y-2 rounded-lg bg-[#fff1dc] p-2">
            <p>Zruší sa len tento zápis o príjme {pieces(e.qty)}. Objednávky a dodacie listy sa nezmenia.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={!online||busy} onClick={()=>void submit({kind:"void",target:e.request})}>Potvrdiť zrušenie príjmu</button>
              <button type="button" className={subtle} disabled={busy} onClick={()=>setVoiding(null)}>Ponechať príjem</button>
            </div>
          </div>}
        </li>)}</ul></details>}
    </>}
  </section>;
}
