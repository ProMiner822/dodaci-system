"use client";
import {useId,useRef,useState} from "react";
import {offlineDraftKeys,signatureKey} from "./offline-drafts";

type State="sent"|"sending"|"review"|"missing";
type Row={venue:string;qty:number;state:State};
type Completed={completedAt:number;undelivered:string[]};
type Snapshot={rows:Row[];revision:string;completed:Completed|null;changed:boolean};
type Props={date:string;account:string;stops:{venue:string;qty:number}[];progress:Record<string,Exclude<State,"missing">>|null;
  online:boolean;demo?:boolean};
const path="/api/vodic";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-semibold disabled:opacity-50";
const timeFormat=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",hour:"2-digit",minute:"2-digit"});
export const stopAnchor=(index:number)=>"zastavka-"+(index+1);
async function request<T>(url:string,body?:object):Promise<T>{
  const res=await fetch(url,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||"Stav jazdy sa nepodarilo overiť.");
  return data as T;
}

export function FinishCheck({date,account,stops,progress,online,demo=false}:Props){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[saved,setSaved]=useState<Snapshot|null>(null);
  const [drafts,setDrafts]=useState<Set<string>|null>(null),[undelivered,setUndelivered]=useState<string[]>([]),[error,setError]=useState("");
  const heading=useId(),lock=useRef(false);
  const fallback:Row[]=stops.map(s=>({...s,state:progress?.[s.venue]??"missing"}));
  const rows=saved?.rows??fallback;
  const done=saved?.completed;
  const keyFor=(venue:string)=>signatureKey(account,date,demo?"cubicon-trial":venue);
  const flags=async(list:Row[])=>{
    const verified=await offlineDraftKeys(list.filter(r=>r.state==="missing").map(r=>keyFor(r.venue)));
    setDrafts(verified);
    return verified;
  };
  async function load(){
    if(lock.current)return;
    lock.current=true;setOpen(true);setBusy(true);setError("");setUndelivered([]);
    let snapshot:Snapshot|null=null;
    try{
      if(demo)snapshot={rows:fallback,revision:"test",completed:null,changed:false};
      else if(online&&navigator.onLine)snapshot=await request<Snapshot>(path+"?mode=finish&date="+encodeURIComponent(date));
    }catch(e){setError(e instanceof Error?e.message:"Stav jazdy sa nepodarilo overiť.");}
    setSaved(snapshot);
    try{await flags(snapshot?.rows??fallback);}
    catch{setDrafts(null);}
    finally{lock.current=false;setBusy(false);}
  }
  const sent=rows.filter(r=>r.state==="sent").length;
  const pending=rows.some(r=>r.state==="sending"||r.state==="review");
  const missing=rows.filter(r=>r.state==="missing");
  const marked=done?.undelivered??undelivered;
  const ready=!!saved&&!done&&rows.length>0&&online&&!pending&&
    missing.every(r=>!!drafts&&!drafts.has(keyFor(r.venue))&&undelivered.includes(r.venue));

  async function finish(){
    if(!ready||!saved||lock.current||!navigator.onLine)return;
    lock.current=true;setBusy(true);setError("");
    try{
      if(missing.length&&(await flags(rows)).size)throw Error("V telefóne je ešte uložený podpis. Dokonči dodací list.");
      const result=demo?{completedAt:Date.now(),undelivered}:
        await request<Completed>(path,{action:"finish",date,revision:saved.revision,undelivered});
      setSaved(previous=>previous?{...previous,completed:result}:null);
    }catch(e){
      setError(e instanceof Error?e.message:"Ukončenie jazdy sa nepodarilo overiť.");
      setSaved(null);setUndelivered([]);
    }finally{lock.current=false;setBusy(false);}
  }
  if(!open)return <button type="button" className={primary} onClick={()=>void load()}>{demo?"Skúsiť ukončenie jazdy":"Ukončiť jazdu"}</button>;
  return <section aria-labelledby={heading} className="space-y-3 rounded-xl border border-[#d7e4dc] bg-white p-3 sm:p-4">
    <h3 id={heading} className="text-lg font-bold">{done?"Jazda ukončená":"Kontrola pred ukončením jazdy"}</h3>
    {demo&&<p className="text-sm font-semibold">Skúška. Ukončenie nič nezapisuje do skutočného rozvozu.</p>}
    {busy&&!saved&&<p role="status">Overujem dodacie listy…</p>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {!online&&<p role="status" className="rounded-lg bg-[#f3f8dc] p-2 text-sm">Bez signálu vidíš posledný načítaný stav a podpisy z tohto telefónu. Jazdu potvrdíš po pripojení.</p>}
    {saved?.changed&&<p className="rounded-lg bg-[#f3f8dc] p-2 text-sm">Po poslednom ukončení sa trasa zmenila. Skontroluj ju znova.</p>}
    {done?<p role="status" className="rounded-lg bg-[#edf5ed] p-2 font-semibold">
      Potvrdené o {timeFormat.format(new Date(done.completedAt))} · {sent} odoslaných · {done.undelivered.length} nedoručených
    </p>:<p className="text-sm">{sent} / {rows.length} dodacích listov odoslaných</p>}
    {!rows.length&&<p className="text-sm">Na dnes nie je žiadna zastávka na ukončenie.</p>}
    <ul className="space-y-2">
      {rows.map(r=>{
        const local=!!drafts?.has(keyFor(r.venue));
        const declared=marked.includes(r.venue);
        const index=stops.findIndex(s=>s.venue===r.venue);
        const label=r.state==="sent"?"Dodací list odoslaný":r.state==="sending"?"E-mail sa odosiela":
          r.state==="review"?"Treba overiť odoslanie":declared?"Nedoručené":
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
    </ul>
    {!done&&<p className="text-sm">Ukončenie jazdy neposiela žiadny e-mail.</p>}
    {!done&&missing.length>0&&drafts===null&&!busy&&<p className="text-sm">Podpisy v tomto telefóne sa nepodarilo overiť. Pred ukončením skús obnoviť kontrolu.</p>}
    <div className="flex flex-wrap gap-2">
      {!done&&<button type="button" className={primary} disabled={busy||!ready} onClick={()=>void finish()}>Potvrdiť ukončenie jazdy</button>}
      <button type="button" className={secondary} disabled={busy} onClick={()=>void load()}>Obnoviť kontrolu</button>
      <button type="button" className={secondary} disabled={busy} onClick={()=>setOpen(false)}>Zavrieť prehľad</button>
    </div>
  </section>;
}
