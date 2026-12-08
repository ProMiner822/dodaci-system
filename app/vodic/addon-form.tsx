"use client";
import {useId,useRef,useState} from "react";
import type {FormEvent} from "react";
import {driverAllowsFree} from "@/lib/driver-quantities";

type Saved={venue:string;added:number;addedFree:number;total:number};
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const field="w-full rounded-lg border border-[#adc3b6] bg-white px-3 py-2 text-base";
const path="/api/vodic";
async function request(url:string,body?:object){
  const res=await fetch(url,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||"Doobjednávku sa nepodarilo spracovať.");
  return data;
}

export function AddonForm({date,onAdded}:{date:string;onAdded:(result:Saved)=>void}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[choices,setChoices]=useState<string[]|null>(null);
  const [venue,setVenue]=useState(""),[qty,setQty]=useState(""),[free,setFree]=useState(""),[error,setError]=useState("");
  const busyRef=useRef(false),attempt=useRef<{venue:string;qty:number;free:number;id:string}|null>(null);
  const title=useId();
  const allowFree=driverAllowsFree(venue);
  const freeCount=allowFree?Number(free||"0"):0;
  const validFree=!allowFree||(/^\d*$/.test(free)&&freeCount<=Number(qty));
  async function load(){
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setOpen(true);setError("");
    try{
      const data=await request(path+"?mode=add-ons&date="+encodeURIComponent(date));
      setChoices(data.venues);
      if(!data.venues.includes(venue))setVenue("");
    }catch(e){setError(e instanceof Error?e.message:"Prevádzky sa nepodarilo načítať.");}
    finally{busyRef.current=false;setBusy(false);}
  }
  async function add(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const count=Number(qty);
    if(busyRef.current||!choices?.includes(venue)||!/^\d+$/.test(qty)||count<1||count>2000||!validFree)return;
    busyRef.current=true;setBusy(true);setError("");
    try{
      // Reusing the same key makes pressing Save again after a lost response safe.
      if(attempt.current?.venue!==venue||attempt.current.qty!==count||attempt.current.free!==freeCount)
        attempt.current={venue,qty:count,free:freeCount,id:crypto.randomUUID()};
      const result=await request(path,{action:"add-on",date,venue,qty:count,free:freeCount,requestId:attempt.current.id});
      attempt.current=null;setOpen(false);setVenue("");setQty("");setFree("");onAdded(result);
    }catch(e){setError(e instanceof Error?e.message:"Uloženie sa nepodarilo overiť. Skús uložiť tie isté údaje znova.");}
    finally{busyRef.current=false;setBusy(false);}
  }
  if(!open)return <button type="button" className={primary} onClick={()=>void load()}>+ Pridať doobjednávku</button>;
  return <section aria-labelledby={title} className="space-y-3 rounded-xl border border-[#d7e4dc] bg-[#edf5ed] p-4">
    <h3 id={title} className="font-bold">Pridať doobjednávku</h3>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {choices===null?busy?<p role="status">Načítavam prevádzky…</p>:
      <button type="button" className={primary} onClick={()=>void load()}>Načítať prevádzky</button>
    :choices.length===0?<p>Nie je tu prevádzka, ku ktorej sa dá pridať doobjednávka.</p>:
      <form className="space-y-3" onSubmit={add}>
        <label className="grid gap-1 font-semibold">Prevádzka
          <select className={field} value={venue} disabled={busy} onChange={e=>{setVenue(e.target.value);setFree("");}} required>
            <option value="">Vyber prevádzku</option>
            {choices.map(name=><option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 font-semibold">Pridať kusy celkom
          <input className={field} type="number" inputMode="numeric" min="1" max="2000" step="1" value={qty} disabled={busy} onChange={e=>setQty(e.target.value)} placeholder="Napr. 5" required/>
        </label>
        {allowFree&&<label className="grid gap-1 font-semibold">Z toho grátis (odpis)
          <input className={field} type="number" inputMode="numeric" min="0" max={Number(qty)||0} step="1" value={free} disabled={busy} onChange={e=>setFree(e.target.value)} placeholder="0"/>
        </label>}
        {freeCount>0&&validFree&&<p className="text-sm">{Number(qty)-freeCount} ks platených, {freeCount} ks grátis.</p>}
        <p className="text-sm">{venue==="EDOKIN Cubicon · ďalšia dodávka"
          ?"Vznikne samostatná zastávka s novým dodacím listom. Pôvodný doklad sa nezmení."
          :"Kusy sa pripočítajú k dnešnej nákladke."}</p>
        <button className={primary} disabled={busy||!venue||!/^\d+$/.test(qty)||Number(qty)<1||Number(qty)>2000||!validFree}>{busy?"Ukladám…":"Uložiť doobjednávku"}</button>
      </form>}
    <button type="button" className="rounded-lg border border-[#adc3b6] px-3 py-2 font-semibold" disabled={busy}
      onClick={()=>{setOpen(false);setChoices(null);setError("");}}>Zavrieť</button>
  </section>;
}
