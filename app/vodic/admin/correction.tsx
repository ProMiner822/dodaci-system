"use client";
import {useState} from "react";
import type {readBilling} from "@/lib/driver-owner-billing";
import type {Disposition} from "@/lib/driver-owner-doc-state";
type Doc=Awaited<ReturnType<typeof readBilling>>["docs"][number];
export const dispositionLabel=(d:Disposition)=>d==="test"?"Skúšobný":d==="error"?"Chybný":"Platný";
const timestamp=(n:number)=>new Intl.DateTimeFormat("sk-SK",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Bratislava"}).format(new Date(n));

export function DeliveryCorrection({doc,onSaved}:{doc:Doc;onSaved:()=>void}){
 const [next,setNext]=useState<Disposition|null>(null),[reason,setReason]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=!!doc.invoice||doc.correctionBlocked;
 async function save(){
   if(!next||!confirmed||reason.trim().length<3||busy||lock)return;
   setBusy(true);setError("");
   try{
     const r=await fetch("/api/vodic-fakturacia",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",
       body:JSON.stringify({id:doc.id,date:doc.date,revision:doc.revision,disposition:next,reason:reason.trim(),confirmed:true})});
     const result=await r.json();if(!r.ok||result.disposition!==next)throw Error(result.error||"Stav sa nepodarilo overiť. Pred ďalším pokusom obnov zoznam.");
     onSaved();
   }catch(e){setError(e instanceof Error?e.message:"Stav sa nepodarilo overiť. Obnov zoznam.");}
   finally{setBusy(false);}
 }
 return <section className="tp-correction">
   <h3>Oprava dodávky</h3>
   <div className={"tp-correction-state "+(doc.disposition==="active"?"active":"excluded")}>{dispositionLabel(doc.disposition)}{doc.disposition!=="active"?" · mimo výpočtov":""}</div>
   <p>Mení iba internú evidenciu. Podpis, odoslaný PDF a e-mail ostanú zachované. iDoklad sa nemení.</p>
   {lock?<p className="tp-state error">{doc.invoice?"Doklad má priradenú faktúru. Opravu treba najprv zosúladiť s fakturáciou.":"Dodávka má nejasné záznamy. Najprv ich over."}</p>:
    next===null?<div className="tp-correction-actions">{doc.disposition==="active"?<>
      <button className="tp-secondary" onClick={()=>setNext("test")}>Označiť ako skúšku</button>
      <button className="tp-secondary" onClick={()=>setNext("error")}>Označiť ako chybný</button>
    </>:<button className="tp-secondary" onClick={()=>setNext("active")}>Vrátiť medzi platné</button>}</div>:
    <form className="tp-correction-form" onSubmit={e=>{e.preventDefault();void save();}}>
     <b>{next==="active"?"Obnoviť doklad":"Vylúčiť: "+dispositionLabel(next)}</b>
     <label>Dôvod (povinný)<textarea required minLength={3} maxLength={240} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder={next==="test"?"Napr. test rozvozu, bez skutočnej dodávky":"Stručne opíš dôvod opravy"}/></label>
     <label className="tp-correction-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/><span>{next==="active"?"Potvrdzujem, že doklad patrí do reálnej evidencie.":"Potvrdzujem, že doklad nemá byť zahrnutý do interných výpočtov ani podkladov na fakturáciu. Overil som, že neexistuje faktúra, ktorá vyžaduje opravu."}</span></label>
     {error&&<p role="alert" className="tp-state error">{error}</p>}
     <div className="tp-correction-actions"><button className="tp-primary" disabled={busy||!confirmed||reason.trim().length<3} type="submit">{busy?"Ukladám…":"Potvrdiť opravu"}</button><button type="button" className="tp-secondary" disabled={busy} onClick={()=>{setNext(null);setConfirmed(false);setReason("");setError("");}}>Zrušiť</button></div>
    </form>}
   {!!doc.audit.length&&<details className="tp-correction-history"><summary>História opráv ({doc.audit.length})</summary><ol>{doc.audit.slice().reverse().map((a,i)=><li key={i}><b>{dispositionLabel(a.disposition)} · {timestamp(a.changedAt)}</b><span>{a.reason}</span></li>)}</ol></details>}
 </section>
}
