"use client";
import {summarizeRide,type RideRow,type RideQuantity} from "../../lib/driver-ride-summary";
import {Icon} from "./admin/design";

type Props={rows:RideRow[];quantities:RideQuantity[];completed?:{completedAt:number;undelivered:string[]}|null;rideStartedAt?:number|null;demo?:boolean};
const pieces=(n:number)=>n.toLocaleString("sk-SK")+" ks";
const time=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",hour:"2-digit",minute:"2-digit"});
function duration(start:number|null|undefined,end:number){
  if(typeof start!=="number"||!Number.isFinite(start)||start<=0||end<start)return "Neoverené";
  const minutes=Math.floor((end-start)/60000);
  return minutes===0?"< 1 min":minutes<60?minutes+" min":Math.floor(minutes/60)+" h "+minutes%60+" min";
}

export function RideSummary({rows,quantities,completed,rideStartedAt,demo=false}:Props){
  const summary=summarizeRide(rows,quantities,completed?.undelivered??[]);
  const partial=summary.unknown>0;
  const verified=summary.sent-summary.unknown>0||!!completed&&summary.sent===0;
  const allDelivered=summary.sent+summary.unsignedStops===rows.length;
  const missing=summary.details.filter(r=>r.total===null);
  const known=(n:number)=>verified?pieces(n):"—";
  return <div className="dv-ride-report space-y-3">
    {completed&&<div className={"dv-ride-report-hero"+(!allDelivered||summary.unsignedStops?" dv-ride-report-partial":"")} role="status">
      <div className="dv-ride-report-status"><Icon name="check" size={23}/><span>{demo?"Skúšobná jazda ukončená":summary.unsignedStops?"Jazda ukončená · chýbajú doklady":allDelivered?"Rozvoz dokončený":"Jazda ukončená s nedoručenými"}</span></div>
      <p>Potvrdené o {time.format(new Date(completed.completedAt))}</p>
      <div className="dv-ride-report-total"><span>{partial||summary.unsignedStops?"Dodané podľa DL":"Skutočne dodané"}</span><strong>{known(summary.physical)}</strong></div>
      <div className="dv-ride-report-sub"><span>Zastávky s potvrdeným DL <b>{summary.sent}/{rows.length}</b></span><span>Trvanie jazdy <b>{duration(rideStartedAt,completed.completedAt)}</b></span>{completed.undelivered.length>0&&<span>Nedoručené <b>{completed.undelivered.length}</b></span>}</div>
    </div>}
    <div className="dv-ride-report-metrics">
      <div><span>Fakturovateľné</span><strong>{known(summary.paid)}</strong></div>
      <div><span>Grátis</span><strong>{known(summary.free)}</strong></div>
      <div><span>V pláne</span><strong>{pieces(summary.planned)}</strong></div>
      <div><span>Overené doklady</span><strong>{summary.documents}</strong></div>
    </div>
    {summary.unsignedStops>0&&<p className="dv-warning" role="status">Vodič potvrdil ďalších {pieces(summary.unsigned)} bez dodacieho listu ({summary.unsignedStops} zastávok). Nie sú vo fakturovateľných kusoch ani v počte DL.</p>}
    {partial&&<p className="dv-warning" role="status">Pri {summary.unknown} {summary.unknown===1?"zastávke":"zastávkach"} je odoslanie potvrdené, ale počty nie sú spoľahlivo dostupné. Zobrazené sumy zahŕňajú len overené množstvá.</p>}
    <section className="dv-ride-compare" aria-label="Rozdiely dodávok">
      <h4>Objednané vs. dodané</h4>
      <p className="dv-ride-compare-hint">Plán vrátane doobjednávok · skutočné množstvo z DL alebo potvrdenia vodiča</p>
      {!summary.differences.length&&<p className="dv-ride-no-diff">{!missing.length?"Všetky množstvá sedia.":"Zatiaľ žiadny overený rozdiel."}</p>}
      <ul className="space-y-2">
        {summary.differences.map(r=><li key={r.venue} className="dv-ride-difference">
          <div className="dv-ride-difference-name"><strong>{r.venue}</strong><span className={r.difference!>0?"dv-diff-plus":"dv-diff-minus"}>{r.difference!>0?"+":""}{r.difference} ks</span></div>
          <div className="dv-ride-difference-values"><span>Plán <b>{pieces(r.qty)}</b></span><span>Dodané <b>{pieces(r.total!)}</b></span></div>
          {r.state==="handover"&&<small>Potvrdenie vodiča bez DL</small>}{r.total===0&&completed?.undelivered.includes(r.venue)&&<small>Nedoručené</small>}
        </li>)}
      </ul>
      {missing.length>0&&<p className="dv-ride-compare-hint">Bez overeného množstva: {missing.length} {missing.length===1?"zastávka":missing.length<=4?"zastávky":"zastávok"}.</p>}
      <details className="dv-ride-all">
        <summary>Všetky zastávky ({rows.length})</summary>
        <ul className="space-y-2 pt-2">{summary.details.map(r=><li key={r.venue} className="dv-ride-difference">
          <div className="dv-ride-difference-name"><strong>{r.venue}</strong>{r.difference!==null&&<span className={r.difference>0?"dv-diff-plus":r.difference<0?"dv-diff-minus":"dv-diff-equal"}>{r.difference>0?"+":""}{r.difference} ks</span>}</div>
          <div className="dv-ride-difference-values"><span>Plán <b>{pieces(r.qty)}</b></span><span>Dodané <b>{r.total===null?"Neoverené":pieces(r.total)}</b></span></div>{r.state==="handover"&&<small>Potvrdenie vodiča bez DL</small>}
        </li>)}</ul>
      </details>
    </section>
    <p className="dv-ride-compare-hint">{demo?"Iba simulácia, bez zápisu a e-mailu.":"Iba prehľad dodacích listov. Faktúry sa nevystavujú."}</p>
  </div>;
}
