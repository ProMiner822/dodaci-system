"use client";
import {useRef,useState} from "react";
import type {HandoverEvent} from "@/lib/driver-route-records";
type Props={date:string;venue:string;current?:HandoverEvent;delivered:number;free:number;valid:boolean;online:boolean;
  disabled:boolean;rehearsal:boolean;onSaved:(event:HandoverEvent)=>void};
export function HandoverPanel({date,venue,current,delivered,free,valid,online,disabled,rehearsal,onSaved}:Props){
  const [open,setOpen]=useState(false),[voided,setVoided]=useState(false),[reason,setReason]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const request=useRef<{key:string;id:string}|null>(null),lock=useRef(false);
  async function save(){
    if(lock.current||disabled||!voided&&!valid||!confirmed||reason.trim().length<3||(!rehearsal&&(!online||!navigator.onLine)))return;
    const actual=voided?0:delivered,gr=voided?0:free;
    const key=JSON.stringify([date,venue,actual,gr,voided,reason.trim(),current?.id??null]);
    if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()};
    const id=request.current.id;
    lock.current=true;setBusy(true);setError("");
    try{
      let event:HandoverEvent;
      if(rehearsal){event={id,delivered:actual,free:gr,...(voided?{voided:true as const}:{}),reason:reason.trim(),at:Date.now(),by:"skúška"};}
      else{
        const r=await fetch("/api/vodic",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",
          body:JSON.stringify({action:"handover",stop:{date,venue},delivered:actual,free:gr,...(voided?{voided:true}:{}),reason:reason.trim(),requestId:id,
            expectedId:current?.id??null,confirmed:true})});
        const data=await r.json();if(!r.ok||data.handover?.id!==id)throw Error(data.error||"Stav sa nepodarilo overiť. Obnov rozvoz.");
        event=data.handover;
      }
      onSaved(event);setOpen(false);setVoided(false);setReason("");setConfirmed(false);request.current=null;
    }catch(e){setError(e instanceof Error?e.message:"Potvrdenie sa nepodarilo overiť. Obnov rozvoz.");}
    finally{lock.current=false;setBusy(false);}
  }
  return <section className="dv-handover">
    {current&&<><b className="dv-handover-title">Doručené · chýba dodací list</b><p>{current.delivered} ks · {current.free} grátis · potvrdené vodičom</p><p>{current.reason}</p></>}
    {!open?<div className="flex flex-wrap gap-2"><button type="button" className="dv-handover-button" disabled={disabled||!valid||(!online&&!rehearsal)} onClick={()=>{setOpen(true);setVoided(false);setError("");setConfirmed(false);setReason("");}}>{current?"Upraviť potvrdené množstvo":"Potvrdiť doručenie bez podpisu"}</button>{current&&<button type="button" className="dv-handover-cancel" disabled={disabled||(!online&&!rehearsal)} onClick={()=>{setOpen(true);setVoided(true);setConfirmed(false);setReason("");setError("");}}>Zrušiť potvrdenie</button>}</div>:
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();void save();}}>
      <b>{voided?"Zrušiť chybné potvrdenie":current?"Upraviť potvrdenie":"Doručené bez podpísaného DL"}</b>
      <p>{voided?"Zastávka sa vráti medzi nedokončené. História potvrdenia zostane zachovaná.":"Potvrdzuješ odovzdanie "+delivered+" ks ("+free+" grátis). Nevytvorí sa podpis ani e-mail; doklad zostane na doriešenie."}</p>
      <label className="block font-semibold">Dôvod<textarea className="dv-handover-reason" required minLength={3} maxLength={240} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder="Napr. príjemca nemohol podpísať"/></label>
      <label className="dv-handover-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/> {voided?"Potvrdzujem, že pôvodné potvrdenie bolo nesprávne.":"Potvrdzujem, že tovar bol skutočne odovzdaný."}</label>
      {error&&<p role="alert" className="text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="submit" className="dv-handover-button" disabled={busy||disabled||!voided&&!valid||!confirmed||reason.trim().length<3||(!online&&!rehearsal)}>{busy?"Ukladám…":"Uložiť potvrdenie"}</button><button type="button" className="dv-handover-cancel" disabled={busy} onClick={()=>{setOpen(false);setError("");}}>Zrušiť</button></div>
    </form>}
  </section>;
}
