"use client";
import {useEffect,useState} from "react";
type Sale={number:string;paid:number;free:number;unit:number|null;grossCents:number};
type Row={venue:string;ordered:number|null;added:number;addedFree:number;latest:"ready"|"sending"|"sent"|"review";sales:Sale[];excluded?:number;handover?:{delivered:number;free:number;at:number;reason:string;by:string};unknown:boolean;overlap:boolean};
type Reconciliation={short:number;extra:number;matched:number;pending:number;review:number;
  differences:{venue:string;planned:number;delivered:number;free:number;delta:number}[]};
type Report={date:string;closed:boolean|null;count:number|null;ordered:number|null;added:number;paid:number;free:number;
  grossCents:number;verifiedNotes:number;followUp:number;open:number;incomplete:number;historyBounded:boolean;unsignedStops?:number;unsignedPieces?:number;rows:Row[];reconciliation?:Reconciliation|null};
const cls="rounded-xl border border-[#d7e4dc] bg-white p-3";
const n=new Intl.NumberFormat("sk-SK");
const money=new Intl.NumberFormat("sk-SK",{style:"currency",currency:"EUR"});
const unit=new Intl.NumberFormat("sk-SK",{style:"currency",currency:"EUR",maximumFractionDigits:4});
function pieces(value:number|null){return value===null?"—":n.format(value)+" ks";}
function Metric({title,value,hint}:{title:string;value:string;hint:string}){
  return <div className={cls}><dt className="text-sm font-semibold">{title}</dt><dd className="text-xl font-bold tabular-nums">{value}</dd><dd className="text-xs text-[#415b4d]">{hint}</dd></div>;
}
export function OwnerDaily({today,online}:{today:string;online:boolean}){
  const [day,setDay]=useState(today),[rev,setRev]=useState(0),[report,setReport]=useState<Report|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    if(!online)return;
    const c=new AbortController();
    fetch("/api/vodic-prehlad?"+new URLSearchParams({date:day}),{cache:"no-store",signal:c.signal}).then(async res=>{
      const p=await res.json();
      if(!res.ok)throw Error(p.error||"Prehľad sa nepodarilo načítať.");
      if(!c.signal.aborted){setReport(p);setError("");}
    }).catch(e=>{if(!c.signal.aborted){setReport(null);setError(e.message);}});
    return ()=>c.abort();
  },[day,rev,online]);
  const active=report?.date===day?report:null;
  const partial=!!active&&(active.incomplete>0||active.historyBounded);
  const known=(value:string)=>!partial?value:active?.verifiedNotes?"≥ "+value:"—";
  const min=new Date(Date.parse(today+"T00:00:00Z")-89*86400000).toISOString().slice(0,10);
  return <section aria-labelledby="owner-daily-title" className="space-y-4 rounded-2xl bg-[#e8f1e9] p-4">
    <div><p className="text-xs font-bold tracking-widest text-[#415b4d]">LEN PRE SPRÁVCU</p><h2 id="owner-daily-title" className="text-2xl font-bold">Denný prehľad</h2></div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm font-semibold">Deň
        <input type="date" min={min} max={today} value={day} onChange={e=>{
          if(e.target.value&&e.target.validity.valid){setDay(e.target.value);setError("");}
        }} className="rounded-lg border border-[#adc3b6] bg-white p-2 text-base" />
      </label>
      <button type="button" disabled={!online} onClick={()=>{setReport(null);setError("");setRev(r=>r+1);}}
        className="rounded-lg border border-[#adc3b6] bg-white p-2 text-sm font-bold disabled:opacity-50">Obnoviť</button>
    </div>
    {!online&&<p role="status" className={cls+" text-sm"}>Bez signálu. Prehľad sa obnoví po pripojení.</p>}
    {error&&<p role="alert" className={cls+" text-sm text-red-800"}>{error}</p>}
    {!active&&!error&&online&&<p role="status">Načítavam prehľad…</p>}
    {active&&<>
      {active.closed===false&&<p className={cls+" text-sm"}>Predbežný stav pred uzávierkou o 06:00.</p>}
      {active.ordered===null&&<p className={cls+" text-sm"}>{day!==today?"Pri starších dňoch zobrazujem doobjednávky a evidované doklady; pôvodné objednávky nie sú v tomto prehľade dostupné.":"Pôvodné objednávky sa nepodarilo načítať. Doklady a ručné doobjednávky sú zobrazené."}</p>}
      <dl className="grid grid-cols-2 gap-2">
        <Metric title="Objednané spolu" value={pieces(active.ordered===null?null:active.ordered+active.added)} hint={active.ordered===null?"Bez údajov o pôvodných objednávkach":pieces(active.ordered)+" online + "+pieces(active.added)+" ručne"}/>
        <Metric title="Ručné doobjednávky" value={pieces(active.added)} hint="Kusy pridané v Rozvoze"/>
        <Metric title="Dodané podľa dokladov" value={known(pieces(active.paid+active.free))} hint={pieces(active.free)+" z toho grátis"}/>
        <Metric title="Predané (platené)" value={known(pieces(active.paid))} hint="Bez kusov grátis"/>
        <Metric title="Hodnota predaja s DPH" value={known(money.format(active.grossCents/100))} hint="Podľa dokladov, nie prijaté platby"/>
        <Metric title="Započítané doklady" value={n.format(active.verifiedNotes)} hint={active.open+" nevybavených · "+active.followUp+" na overenie"}/>
      </dl>
      {active.reconciliation&&<section aria-labelledby="owner-reconcile" className={cls+" space-y-3"}>
        <h3 id="owner-reconcile" className="font-bold">Rozdiely po rozvoze</h3>
        <p className="text-sm">Objednané vrátane doobjednávok porovnávam s dodanými kusmi podľa potvrdených dokladov. Grátis sa ráta medzi dodané.</p>
        <div className="flex flex-wrap gap-2 text-sm font-bold">
          <span className="rounded-full bg-[#fff1dc] px-3 py-1 text-[#75370f]">Menej: {pieces(active.reconciliation.short)}</span>
          <span className="rounded-full bg-[#e8f1e9] px-3 py-1">Navyše: {pieces(active.reconciliation.extra)}</span>
        </div>
        {!!active.reconciliation.differences.length&&<ul className="space-y-2 border-t border-[#d7e4dc] pt-2">
          {active.reconciliation.differences.map(r=><li key={r.venue} className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
            <div><p className="font-bold">{r.venue}</p>
              <p>Objednané {pieces(r.planned)} · Dodané {pieces(r.delivered)}{r.free>0?" (z toho "+pieces(r.free)+" grátis)":""}</p>
            </div>
            <p className="font-bold tabular-nums">{r.delta>0?"+":"−"}{pieces(Math.abs(r.delta))}</p>
          </li>)}
        </ul>}
        {!active.reconciliation.differences.length&&<p className="text-sm">{active.reconciliation.matched>0?"V porovnaných zastávkach zatiaľ nie je rozdiel.":"Zatiaľ nie sú potvrdené doklady na porovnanie."}</p>}
        <p className="text-xs text-[#415b4d]">{active.reconciliation.matched} bez rozdielu · {active.reconciliation.pending} čaká na potvrdenie · {active.reconciliation.review} na overenie</p>
      </section>}
      {!!active.unsignedStops&&<p className={cls+" text-sm"}>Potvrdené vodičom bez DL: {pieces(active.unsignedPieces??0)}. Nie sú vo fakturácii.</p>}
      {partial&&<p role="status" className={cls+" text-sm"}>Niektoré staršie alebo nejednoznačné doklady sa nedajú bezpečne započítať. Sumy a kusy zahŕňajú len dohľadateľné údaje.</p>}
      <div className="space-y-2"><h3 className="font-bold">Podľa prevádzky</h3>
      {!active.rows.length&&<p className={cls}>Na tento deň tu nie sú objednávky ani doklady.</p>}
      {active.rows.map(r=><article key={r.venue} className={cls+" space-y-2"}>
        <h4 className="font-bold">{r.venue}</h4>
        <p className="text-sm">Online: {pieces(r.ordered)} · Ručne: {pieces(r.added)}{r.addedFree>0?" (z toho "+pieces(r.addedFree)+" grátis)":""}</p>
        {r.handover&&<p className="text-sm font-bold text-amber-900">Doručené bez DL: {pieces(r.handover.delivered)} · {r.handover.reason}</p>}
        {(r.excluded??0)>0&&<p className="text-sm font-medium">Vylúčené doklady: {r.excluded}. Nie sú v dodaných kusoch.</p>}
        {r.latest==="review"||r.latest==="sending"?<p className="text-sm font-medium">Doklad ešte nie je potvrdený.</p>:null}
        {!!r.sales.length&&<ul className="space-y-2 border-t border-[#d7e4dc] pt-2">{r.sales.map(s=><li key={s.number} className="text-sm">
          <span className="block break-all text-xs text-[#415b4d]">{s.number}</span>
          {pieces(s.paid)} platených{s.free>0?" + "+pieces(s.free)+" grátis":""}
          {s.unit===null?"": " · "+unit.format(s.unit)+" / ks"} · <strong>{money.format(s.grossCents/100)}</strong>
        </li>)}</ul>}
        {(r.unknown||r.overlap)&&<p className="text-sm font-medium">{r.overlap?"Doklad z Rozvozu sa pre možnú duplicitu nezapočítal.":"Starší doklad bez uloženého rozpisu."}</p>}
      </article>)}</div>
    </>}
  </section>;
}
