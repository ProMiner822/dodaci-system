"use client";
import {useEffect,useState} from "react";
type Doc={id:string;number:string;date:string;venue:string;paid:number;free:number;grossCents:number;source:"legacy"|"driver";invoice:string|null;revision:string|null};
type Bill={from:string;to:string;docs:Doc[];unresolved:number;noCharge:number;historyBounded:boolean};
const light="rounded-xl border border-[#d7e4dc] bg-white p-3";
const button="rounded-lg border border-[#adc3b6] bg-white px-2.5 py-2 text-sm font-bold disabled:opacity-50";
const day=(date:string,offset:number)=>new Date(Date.parse(date+"T00:00:00Z")+offset*86400000).toISOString().slice(0,10);
const skDay=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava"});
const eur=new Intl.NumberFormat("sk-SK",{style:"currency",currency:"EUR"});
const dateText=(value:string)=>skDay.format(new Date(value+"T12:00:00Z"));
const money=(cents:number)=>eur.format(cents/100);
function groups(docs:Doc[]){
  const map=new Map<string,Doc[]>();
  for(const doc of docs){
    if(!map.has(doc.venue))map.set(doc.venue,[]);
    map.get(doc.venue)!.push(doc);
  }
  return [...map];
}
function BillingNote({doc,ready,onEdit,onClose,onSave,busy,editing}:{
  doc:Doc;ready:boolean;onEdit:()=>void;onClose:()=>void;onSave:(invoice:string|null)=>Promise<boolean>;busy:boolean;editing:boolean;
}){
  const [number,setNumber]=useState(doc.invoice??"");
  const [undo,setUndo]=useState(false);
  return <li className="space-y-2 border-t border-[#d7e4dc] pt-3">
    <div className="flex flex-wrap justify-between gap-2 text-sm">
      <div className="min-w-0"><span className="block break-all font-semibold">{doc.number}</span>
        <span className="text-[#415b4d]">{dateText(doc.date)} · {doc.paid} ks platených{doc.free?" + "+doc.free+" ks grátis":""}</span>
      </div>
      <p className="font-semibold tabular-nums">{money(doc.grossCents)}</p>
    </div>
    {!!doc.invoice&&<p className="text-sm break-all">Priradená faktúra: <strong>{doc.invoice}</strong></p>}
    {!editing?<button type="button" className={button} disabled={!ready||busy}
      onClick={()=>{setNumber(doc.invoice??"");setUndo(false);onEdit();}}>
      {doc.invoice?"Upraviť priradenie":"Priradiť faktúru"}
    </button>:<form className="space-y-2" onSubmit={async e=>{
      e.preventDefault();
      if(busy||!ready||!number.trim())return;
      if(await onSave(number.trim()))onClose();
    }}>
      <label className="grid gap-1 text-sm font-semibold">Číslo existujúcej faktúry
        <input required maxLength={64} value={number} disabled={!ready||busy} onChange={e=>setNumber(e.target.value)}
          className="min-w-0 rounded-lg border border-[#adc3b6] bg-white p-2 text-base" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="rounded-lg bg-[#153b2c] px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
          disabled={!ready||busy||!number.trim()}>{busy?"Ukladám…":"Uložiť priradenie"}</button>
        <button type="button" className={button} onClick={onClose} disabled={busy}>Zrušiť</button>
        {doc.invoice&&!undo&&<button type="button" className={button} onClick={()=>setUndo(true)} disabled={!ready||busy}>Zrušiť priradenie</button>}
      </div>
      {doc.invoice&&undo&&<div className="space-y-2 rounded-lg bg-[#fff1dc] p-2 text-sm">
        <p>Doklad sa vráti medzi nepriradené. Existujúca faktúra sa tým nezmení.</p>
        <button type="button" className={button} disabled={!ready||busy} onClick={async()=>{if(await onSave(null))onClose();}}>Potvrdiť zrušenie priradenia</button>
      </div>}
    </form>}
  </li>;
}

function AccountingExport({today,online}:{today:string;online:boolean}){
  const current=today.slice(0,7);
  const [month,setMonth]=useState(current);
  const date=new Date(today+"T00:00:00Z");
  const min=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()-3,1)).toISOString().slice(0,7);
  const valid=/^20\d\d-(0[1-9]|1[0-2])$/.test(month)&&month>=min&&month<=current;
  return <section aria-labelledby="owner-export-title" className={light+" space-y-2"}>
    <h3 id="owner-export-title" className="font-bold">Mesačný export pre účtovníctvo</h3>
    <p className="text-sm">Potvrdené dodacie listy po prevádzkach, vrátane grátis a čísla priradenej faktúry. CSV pre Excel.</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm font-semibold">Mesiac exportu
        <input type="month" min={min} max={current} value={month} onChange={e=>setMonth(e.target.value)}
          className="rounded-lg border border-[#adc3b6] bg-white p-2 text-base" />
      </label>
      {valid&&online?<a className={button} href={"/api/vodic-export?"+new URLSearchParams({month})}
        download={"Tropic-dodacie-listy-"+month+".csv"}>Stiahnuť mesačný CSV</a>:
        <button type="button" className={button} disabled>Stiahnuť mesačný CSV</button>}
    </div>
    {!valid&&<p role="status" className="text-sm">Vyber tento mesiac alebo jeden z troch predchádzajúcich.</p>}
  </section>;
}

export function OwnerBilling({today,online}:{today:string;online:boolean}){
  const month=today.slice(0,7)+"-01",min=day(today,-89);
  const [from,setFrom]=useState(month),[to,setTo]=useState(today),[rev,setRev]=useState(0);
  const [bill,setBill]=useState<Bill|null>(null),[error,setError]=useState(""),[saved,setSaved]=useState("");
  const [editing,setEditing]=useState<string|null>(null),[busy,setBusy]=useState(false),[filter,setFilter]=useState<"unlinked"|"linked"|"all">("unlinked");
  const range=from>=min&&from<=to&&to<=today;
  useEffect(()=>{
    if(!online||!range)return;
    const c=new AbortController();
    fetch("/api/vodic-fakturacia?"+new URLSearchParams({from,to}),{cache:"no-store",signal:c.signal}).then(async res=>{
      const p=await res.json();if(!res.ok)throw Error(p.error||"Zoznam sa nepodarilo načítať.");
      if(!c.signal.aborted){setBill(p);setError("");}
    }).catch(e=>{if(!c.signal.aborted){setBill(null);setError(e.message);}});
    return ()=>c.abort();
  },[from,to,rev,online,range]);
  const active=bill?.from===from&&bill.to===to&&range?bill:null;
  const docs=active?.docs??[];
  const pending=docs.filter(d=>!d.invoice);
  const total=pending.reduce((n,d)=>n+d.grossCents,0);
  const filtered=docs.filter(d=>filter==="all"||(filter==="linked"?!!d.invoice:!d.invoice));
  function reset(){
    setBill(null);setEditing(null);setError("");setSaved("");setRev(r=>r+1);
  }
  async function save(doc:Doc,invoice:string|null){
    if(!online||busy)return false;
    setBusy(true);setError("");setSaved("");
    try{
      const r=await fetch("/api/vodic-fakturacia",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({date:doc.date,id:doc.id,revision:doc.revision,invoice})});
      const result=await r.json();if(!r.ok)throw Error(result.error||"Priradenie sa nepodarilo uložiť.");
      setBill(current=>current?{...current,docs:current.docs.map(d=>d.id===doc.id&&d.date===doc.date?
        {...d,invoice:result.invoice,revision:result.revision}:d)}:null);
      setSaved(invoice?"Faktúra priradená k dokladu "+doc.number+".":"Priradenie dokladu "+doc.number+" zrušené.");
      return true;
    }catch(e){setError(e instanceof Error?e.message:"Stav sa nepodarilo overiť. Pred ďalším pokusom obnov zoznam.");return false;}
    finally{setBusy(false);}
  }
  return <section aria-labelledby="owner-billing-title" className="space-y-4 rounded-2xl bg-[#e8f1e9] p-4">
    <div><p className="text-xs font-bold tracking-widest text-[#415b4d]">LEN PRE SPRÁVCU</p><h2 id="owner-billing-title" className="text-2xl font-bold">Doklady na fakturáciu</h2></div>
    <AccountingExport today={today} online={online}/>
    <p className={light+" text-sm"}>Zobrazuje potvrdené dodacie listy. Ak už faktúra existuje, ulož sem jej číslo. Tým sa faktúra nevytvára, neposiela ani neupravuje.</p>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Od<input type="date" min={min} max={today} value={from} disabled={busy} onChange={e=>{if(e.target.value){setFrom(e.target.value);reset();}}}
        className="min-w-0 w-full rounded-lg border border-[#adc3b6] bg-white p-2 text-base"/></label>
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Do<input type="date" min={min} max={today} value={to} disabled={busy} onChange={e=>{if(e.target.value){setTo(e.target.value);reset();}}}
        className="min-w-0 w-full rounded-lg border border-[#adc3b6] bg-white p-2 text-base"/></label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy} onClick={()=>{setFrom(month);setTo(today);reset();}}>Tento mesiac</button>
      <button type="button" className={button} disabled={busy} onClick={()=>{const end=day(month,-1);setFrom(end.slice(0,7)+"-01");setTo(end);reset();}}>Minulý mesiac</button>
      <button type="button" className={button} disabled={!online||busy||!range} onClick={reset}>Obnoviť</button>
    </div>
    {!range&&<p role="alert" className={light+" text-sm"}>Vyber platné obdobie v rámci posledných 90 dní.</p>}
    {!online&&<p role="status" className={light+" text-sm"}>Bez signálu. Evidencia sa obnoví po pripojení.</p>}
    {error&&<p role="alert" className={light+" text-sm text-red-800"}>{error}</p>}
    {saved&&<p role="status" className={light+" text-sm"}>{saved}</p>}
    {!active&&!error&&range&&online&&<p role="status">Načítavam doklady…</p>}
    {active&&<>
      <div className={light+" space-y-1"}>
        <h3 className="font-bold">Bez priradenej faktúry: {pending.length} dokladov</h3>
        <p className="text-sm">Hodnota dokladov s DPH: <strong>{money(total)}</strong></p>
        <p className="text-xs text-[#415b4d]">Tento stav znamená, že číslo faktúry nie je uložené v Rozvoze. Nie je to potvrdenie, že faktúra neexistuje inde.</p>
      </div>
      {!!active.noCharge&&<p className={light+" text-sm"}>Doklady s nulovou sumou sa v zozname nezobrazujú ({active.noCharge}).</p>}
      {(active.unresolved>0||active.historyBounded)&&<p className={light+" text-sm"}>Zoznam obsahuje iba jednoznačné potvrdené doklady. Nejasné doklady alebo chýbajúca časť archívu nie sú započítané.</p>}
      <label className="grid gap-1 text-sm font-semibold">Zobraziť doklady
        <select value={filter} disabled={busy} onChange={e=>{setFilter(e.target.value as typeof filter);setEditing(null);}}
          className="rounded-lg border border-[#adc3b6] bg-white p-2 text-base">
          <option value="unlinked">Bez priradenej faktúry</option><option value="linked">S priradenou faktúrou</option><option value="all">Všetky</option>
        </select>
      </label>
      {!filtered.length&&<p className={light+" text-sm"}>V tomto období a filtri nie sú doklady.</p>}
      {groups(filtered).map(([venue,rows])=><article key={venue} className={light+" space-y-3"}>
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{venue}</h3>
          <p className="text-sm text-[#415b4d]">{rows.length} · {money(rows.reduce((n,d)=>n+d.grossCents,0))}</p>
        </div>
        <ul className="space-y-3">{rows.map(doc=>{const key=JSON.stringify([doc.date,doc.id]);return <BillingNote key={key} doc={doc}
          editing={editing===key} busy={busy} ready={online} onEdit={()=>setEditing(key)} onClose={()=>setEditing(null)} onSave={invoice=>save(doc,invoice)}/>;})}</ul>
      </article>)}
    </>}
  </section>;
}
