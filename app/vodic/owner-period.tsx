"use client";
import {useEffect,useState} from "react";
import type {ownerPeriodReport,PeriodKind} from "@/lib/driver-owner-period";

type Report=Awaited<ReturnType<typeof ownerPeriodReport>>;
type Totals=Report["currentTotals"];
const n=new Intl.NumberFormat("sk-SK");
const money=new Intl.NumberFormat("sk-SK",{style:"currency",currency:"EUR"});
const dateFmt=new Intl.DateTimeFormat("sk-SK",{day:"numeric",month:"numeric",year:"numeric",timeZone:"UTC"});
const dateText=(key:string)=>dateFmt.format(new Date(key+"T00:00:00Z"));
const rangeText=(from:string,to:string)=>from===to?dateText(from):dateText(from)+" až "+dateText(to);
const field="rounded-lg border border-[#adc3b6] bg-white p-2 text-base";
const button="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-bold disabled:opacity-50";
const box="rounded-xl border border-[#d7e4dc] bg-white p-3";
const metrics=[
  {label:"Predané (platené)",key:"paid"},
  {label:"Grátis",key:"free"},
  {label:"Dodané spolu",key:"delivered"},
  {label:"Hodnota predaja s DPH",key:"grossCents"},
] as const;
function value(key:keyof Totals,v:number){return key==="grossCents"?money.format(v/100):n.format(v)+" ks";}
function change(key:keyof Totals,n:number){return (n>0?"+":n<0?"−":"")+value(key,Math.abs(n));}
function ratio(t:Totals){return t.delivered?new Intl.NumberFormat("sk-SK",{style:"percent",maximumFractionDigits:1}).format(t.free/t.delivered):"—";}
function Metrics({current,previous,complete}:{current:Totals;previous:Totals;complete:boolean}){
  return <dl className="grid grid-cols-2 gap-2">{metrics.map(({label,key})=><div className={box} key={key}>
    <dt className="text-sm font-semibold">{label}</dt>
    <dd className="text-lg font-bold tabular-nums">{value(key,current[key])}</dd>
    <dd className="text-xs text-[#415b4d]">Predtým {value(key,previous[key])}{complete?" · "+change(key,current[key]-previous[key]):""}</dd>
  </div>)}</dl>;
}

function Finance({current,partial,purchaseUnitCents}:{current:Totals;partial:boolean;purchaseUnitCents:number}){
  if(!current.notes||!Number.isSafeInteger(purchaseUnitCents)||!Number.isSafeInteger(current.financeIssues)) return null;
  if(current.financeIssues) return <p className={box+" text-sm"}>Niektorý doklad nemá úplné finančné údaje. Výsledok sa nedá spoľahlivo vypočítať.</p>;
  const labels=[["Tržba bez DPH","netCents"],["DPH z predaja","vatCents"],["Nákupná hodnota dodaných kusov","purchaseCents"],["Výsledok pred ostatnými nákladmi","marginCents"]] as const;
  return <section className={box+" space-y-2"}>
    <h3 className="font-bold">{partial?"Výsledok len z dohľadateľných dokladov":"Výsledok predaja"}</h3>
    <dl className="grid grid-cols-2 gap-3">{labels.map(([label,key])=><div key={key}><dt className="text-sm">{label}</dt><dd className="font-bold tabular-nums">{money.format(current[key]/100)}</dd></div>)}</dl>
    <p className="text-sm">Tržby podľa súm na dokladoch. Nákup počítam po {money.format(purchaseUnitCents/100)} bez DPH aj na dodané grátis kusy.</p>
    {current.delivered>0&&<p className="text-sm">Pred ostatnými nákladmi na dodaný kus: <strong>{money.format(current.marginCents/current.delivered/100)}</strong></p>}
    <p className="text-sm">Bez ostatných prevádzkových nákladov a odpočtov DPH. Nie je to čistý zisk ani DPH na úhradu.</p>
  </section>
}

export function OwnerPeriod({today,online}:{today:string;online:boolean}){
  const [kind,setKind]=useState<PeriodKind>("week");
  const [date,setDate]=useState(today),[rev,setRev]=useState(0),[report,setReport]=useState<Report|null>(null),[error,setError]=useState("");
  const first=new Date(Date.parse(today+"T00:00:00Z")-89*86400000).toISOString().slice(0,10);
  useEffect(()=>{
    if(!online)return;
    const c=new AbortController();
    fetch("/api/vodic-obdobie?"+new URLSearchParams({kind,date}),{cache:"no-store",signal:c.signal}).then(async res=>{
      const p=await res.json();
      if(!res.ok)throw Error(p.error||"Prehľad sa nepodarilo načítať.");
      if(!c.signal.aborted){setReport(p);setError("");}
    }).catch(e=>{if(!c.signal.aborted){setReport(null);setError(e.message);}});
    return ()=>c.abort();
  },[kind,date,rev,online]);
  const active=report?.kind===kind&&report.date===date?report:null;
  const complete=!!active&&!active.historyBounded&&!active.issues&&!active.previousIssues;
  return <section aria-labelledby="owner-period-title" className="space-y-4 rounded-2xl bg-[#e8f1e9] p-4">
    <div><p className="text-xs font-bold tracking-widest text-[#415b4d]">LEN PRE SPRÁVCU</p>
      <h2 id="owner-period-title" className="text-2xl font-bold">Týždenný a mesačný prehľad</h2>
      <p className="mt-1 text-sm">Predaj podľa potvrdených dodacích listov, nie podľa úhrad.</p>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <div role="group" aria-label="Typ obdobia" className="flex gap-2">
        {([["week","Týždeň"],["month","Mesiac"]] as const).map(([v,label])=><button type="button" aria-pressed={kind===v}
          key={v} className={button+(kind===v?" bg-[#153b2c] text-white":" bg-white")} onClick={()=>{setKind(v);setError("");}}>{label}</button>)}
      </div>
      <label className="grid gap-1 text-sm font-semibold">Deň v období
        <input type="date" min={first} max={today} value={date} onChange={e=>{
          if(e.target.value&&e.target.validity.valid){setDate(e.target.value);setError("");}
        }} className={field}/>
      </label>
      <button type="button" disabled={!online} onClick={()=>{setError("");setReport(null);setRev(r=>r+1);}} className={button+" bg-white"}>Obnoviť</button>
    </div>
    {!online&&<p role="status" className={box+" text-sm"}>Bez pripojenia. Prehľad sa obnoví po pripojení.</p>}
    {error&&<p role="alert" className={box+" text-sm text-red-800"}>{error}</p>}
    {!active&&!error&&online&&<p role="status">Načítavam prehľad…</p>}
    {active&&<>
      <div className={box+" space-y-1 text-sm"}>
        <p><strong>Zvolené obdobie:</strong> {rangeText(active.current.from,active.current.to)}</p>
        <p><strong>Predchádzajúce obdobie:</strong> {rangeText(active.previous.from,active.previous.to)}</p>
        {active.inProgress&&<p className="text-[#415b4d]">Obdobie ešte beží. Porovnanie začína prvým dňom oboch období a končí rovnakým dňom v poradí, najneskôr posledným dňom kratšieho obdobia.</p>}
      </div>
      {!complete&&<p role="status" className={box+" text-sm"}>Prehľad je neúplný. Počítajú sa len dohľadateľné potvrdené doklady.
        {active.issues+active.previousIssues>0?" Na overenie: "+active.issues+" v zvolenom období a "+active.previousIssues+" v predchádzajúcom.":""} Rozdiely sa pri neúplných údajoch nepočítajú.</p>}
      <Metrics current={active.currentTotals} previous={active.previousTotals} complete={complete}/>
      {online&&<Finance current={active.currentTotals} partial={active.historyBounded||!!active.issues} purchaseUnitCents={active.purchaseUnitCents}/>}
      <p className={box+" text-sm"}><strong>Podiel grátis z dodaných kusov:</strong> {ratio(active.currentTotals)} · predtým {ratio(active.previousTotals)}</p>
      <div className="space-y-2"><h3 className="font-bold">Podľa prevádzky</h3>
        {!active.venues.length&&<p className={box}>V týchto obdobiach nie sú dohľadateľné potvrdené doklady.</p>}
        {active.venues.map(v=><details key={v.name} className={box+" group"}>
          <summary className="cursor-pointer font-bold">{v.name} · {value("grossCents",v.current.grossCents)}
            {complete?<span className="ml-1 text-sm font-normal text-[#415b4d]">({change("grossCents",v.current.grossCents-v.previous.grossCents)})</span>:null}
          </summary>
          <div className="mt-2 space-y-2">
            {!!(v.issues+v.previousIssues)&&<p className="text-sm">Niektoré doklady tejto prevádzky ešte treba overiť.</p>}
            <Metrics current={v.current} previous={v.previous} complete={complete}/>
            {online&&<Finance current={v.current} partial={active.historyBounded||!!active.issues} purchaseUnitCents={active.purchaseUnitCents}/>}
            <p className="text-sm"><strong>Podiel grátis:</strong> {ratio(v.current)} · predtým {ratio(v.previous)}</p>
          </div>
        </details>)}
      </div>
    </>}
  </section>;
}
