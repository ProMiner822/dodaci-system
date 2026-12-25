"use client";
import {useEffect,useState} from "react";
import type {ownerPendingHandovers} from "@/lib/driver-owner-pending";
import {RouteSignature} from "../test-signature";
import "../driver-v2.css";
type Pending=Awaited<ReturnType<typeof ownerPendingHandovers>>;
type Row=Pending["rows"][number];
type Detail={state:"ready"|"sent"|"sending"|"review";late?:boolean;termsCaptured?:boolean;priceWithVat?:number;address?:string;recipient?:string};
const formatted=(d:string)=>new Intl.DateTimeFormat("sk-SK",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(d+"T12:00:00Z"));
export function PendingHandovers({today}:{today:string}){
 const [data,setData]=useState<Pending|null>(null),[error,setError]=useState(""),[refresh,setRefresh]=useState(0),[selected,setSelected]=useState<Row|null>(null),[verified,setVerified]=useState<{key:string;detail:Detail}|null>(null);
 const [price,setPrice]=useState(""),[confirmedPrice,setConfirmedPrice]=useState<number|undefined>(undefined),[priceCheck,setPriceCheck]=useState(false),[saved,setSaved]=useState("");
 const key=selected?selected.date+"|"+selected.venue:"",detail=verified?.key===key?verified.detail:null;
 useEffect(()=>{
   const c=new AbortController();fetch("/api/vodic-fakturacia?pending=1",{cache:"no-store",signal:c.signal}).then(async res=>{const p=await res.json();if(!res.ok)throw Error(p.error||"Prehľad sa nepodarilo načítať.");if(!c.signal.aborted){setData(p);setError("");}}).catch(e=>{if(!c.signal.aborted)setError(e.message)});
   return ()=>c.abort();
 },[refresh]);
 useEffect(()=>{
   if(!selected)return;
   const ctl=new AbortController();
   fetch("/api/vodic-doklad?"+new URLSearchParams({date:selected.date,venue:selected.venue}),{cache:"no-store",signal:ctl.signal}).then(async res=>{
     const v=await res.json();if(!res.ok)throw Error(v.error||"Stav dokladu sa nepodarilo overiť.");
     if(!ctl.signal.aborted)setVerified({key,detail:v});
   }).catch(e=>{if(!ctl.signal.aborted)setError(e.message)});
   return ()=>ctl.abort();
 },[key,selected]);
 function open(r:Row){setSelected(r);setVerified(null);setConfirmedPrice(undefined);setPrice("");setPriceCheck(false);setError("");setSaved("");}
 const n=Number(price.replace(",","."));
 const priceRequired=!!detail&&detail.state==="ready"&&selected?.date!==today&&!detail.termsCaptured;
 return <section className="tp-panel"><div className="tp-panel-head"><div><h2>Nevybavené dodacie listy</h2><p>Potvrdené odovzdania za posledných 90 dní, pri ktorých ešte chýba odoslaný podpísaný DL.</p></div><button className="tp-secondary" onClick={()=>{setSelected(null);setVerified(null);setRefresh(r=>r+1);setError("");}}>Obnoviť</button></div>
  {saved&&<p role="status" className="tp-correction-state active">{saved}</p>}
  {error&&<p role="alert" className="tp-state error">{error}</p>}
  {!data&&!error&&<p role="status" className="tp-state">Načítavam…</p>}
  {!!data?.issues&&<p className="tp-state error">Časť histórie sa nepodarilo načítať. Výber nemusí byť úplný.</p>}
  {data&&!data.rows.length&&<p className="tp-empty">Žiadne evidované nevybavené dodacie listy v tomto období.</p>}
  <div className="tp-pending-list">{data?.rows.map(r=><article key={r.date+"|"+r.venue}>
    <div><small>{formatted(r.date)}</small><b>{r.venue}</b><span>{r.handover.delivered} ks · grátis {r.handover.free} ks</span><small>{r.handover.reason}</small></div>
    <div><span className="tp-badge warn">{r.state==="ready"?"Chýba DL":"Overiť odoslanie"}</span><button className="tp-secondary" onClick={()=>open(r)}>{r.state==="ready"?"Doplniť podpis":"Overiť"}</button></div>
  </article>)}</div>
  {selected&&<><button className="tp-overlay" aria-label="Zavrieť detail" onClick={()=>setSelected(null)}/><aside role="dialog" aria-modal="true" aria-label="Doplniť podpis" className="tp-drawer">
    <div className="tp-panel-head"><div><h2>{selected.venue}</h2><p>Skutočné dodanie: {formatted(selected.date)}</p></div><button className="tp-icon-button" onClick={()=>setSelected(null)} aria-label="Zavrieť detail">×</button></div>
    <div className="tp-pending-detail"><p>Počet je prevzatý z potvrdenia vodiča: <strong>{selected.handover.delivered} ks</strong>. Nejde o nový závoz.</p>
    {!detail&&!error?<p role="status">Overujem údaje…</p>:null}
    {detail?.state==="ready"&&selected.date!==today&&<p>Podpis musí urobiť príjemca. Dátum dodania zostane {formatted(selected.date)}; dátum podpisu bude dnešný. {detail.address&&<>Dodacia adresa: {detail.address}.</>}</p>}
    {priceRequired&&confirmedPrice===undefined&&<form className="tp-correction-form" onSubmit={e=>{e.preventDefault();if(Number.isFinite(n)&&n>0&&n<=1000&&priceCheck)setConfirmedPrice(n);}}>
      <p className="tp-state error">Cena z pôvodného dňa nebola uložená. Zadaj skutočne dohodnutú cenu za kus s DPH v deň dodania. Aktuálna cena v adresári: {detail?.priceWithVat?.toFixed(2)} € (len orientačne).</p>
      <label>Cena za kus s DPH<input type="text" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} required/></label>
      <label className="tp-correction-check"><input type="checkbox" checked={priceCheck} onChange={e=>setPriceCheck(e.target.checked)}/> Potvrdzujem pôvodnú cenu a správnu prevádzku.</label>
      <button className="tp-primary" disabled={!priceCheck||!Number.isFinite(n)||n<=0||n>1000}>Potvrdiť cenu</button>
    </form>}
    {detail&&(!priceRequired||confirmedPrice!==undefined)&&<div className="dv-app tp-pending-signature"><RouteSignature key={key+":"+confirmedPrice} stop={{date:selected.date,venue:selected.venue,ordered:selected.handover.delivered,plannedFree:selected.handover.free,handover:selected.handover,late:true,latePrice:confirmedPrice}} initial={detail.state} online={true}
      onState={state=>{if(state==="sent"){setSaved("Dodací list bol odoslaný.");setSelected(null);setRefresh(r=>r+1);} }} /></div>}
    </div></aside></>}
 </section>;
}
