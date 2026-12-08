"use client";
import {useEffect,useRef,useState} from "react";
import type {missingSettings,ownerMissingToday} from "@/lib/driver-owner-missing";

type Report=Awaited<ReturnType<typeof ownerMissingToday>>;
type Settings=Awaited<ReturnType<typeof missingSettings>>;
const url="/api/vodic-objednavky-kontrola";
const btn="rounded-lg border border-[#adc3b6] bg-white px-3 py-2 text-sm font-bold disabled:opacity-50";
const box="rounded-xl border border-[#d7e4dc] bg-white p-3";
const weekdays=["Po","Ut","St","Št","Pi","So","Ne"];
const fullDays=["Pondelok","Utorok","Streda","Štvrtok","Piatok","Sobota","Nedeľa"];
const fmt=new Intl.DateTimeFormat("sk-SK",{timeZone:"UTC",day:"numeric",month:"numeric"});
async function invoke(path:string,options:RequestInit={}){
  const res=await fetch(path,{cache:"no-store",...options});
  const result=await res.json();
  if(!res.ok)throw Error(result.error||"Kontrolu sa nepodarilo spracovať.");
  return result;
}

export function OwnerMissing({today,online,compact=false}:{today:string;online:boolean;compact?:boolean}){
  const [report,setReport]=useState<Report|null>(null),[rev,setRev]=useState(0),[error,setError]=useState("");
  const [manage,setManage]=useState(false),[settings,setSettings]=useState<Settings|null>(null),[settingsError,setSettingsError]=useState("");
  const [venue,setVenue]=useState(""),[days,setDays]=useState<number[]>([]),[busy,setBusy]=useState(false),[saved,setSaved]=useState("");
  const writing=useRef(false);
  useEffect(()=>{
    if(!online)return;
    const c=new AbortController();
    invoke(url,{signal:c.signal}).then(p=>{if(!c.signal.aborted){setReport(p);setError("");}})
      .catch(e=>{if(!c.signal.aborted){setReport(null);setError(e.message);}});
    return ()=>c.abort();
  },[today,online,rev]);
  useEffect(()=>{
    if(!online||compact||!manage)return;
    const c=new AbortController();
    invoke(url+"?mode=settings",{signal:c.signal}).then((data:Settings)=>{
      if(!c.signal.aborted){setSettings(data);setSettingsError("");}
    }).catch(e=>{if(!c.signal.aborted){setSettings(null);setSettingsError(e.message);}});
    return ()=>c.abort();
  },[online,compact,manage,rev]);
  const active=report?.date===today?report:null;
  function refresh(){setError("");setReport(null);setRev(v=>v+1);}
  async function save(next:number[]|null){
    if(!settings||!venue||!online||writing.current)return;
    writing.current=true;setBusy(true);setSaved("");setSettingsError("");
    try{
      await invoke(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({venue,days:next,version:settings.version})});
      setSaved("Nastavenie je uložené.");refresh();
    }catch(e){setSettingsError(e instanceof Error?e.message:"Nastavenie sa nepodarilo uložiť.");}
    finally{writing.current=false;setBusy(false);}
  }
  return <section aria-label="Kontrola pravidelných objednávok" className={box+" space-y-3"}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="font-bold">Chýbajúce pravidelné objednávky</h3>
        <p className="text-sm text-[#415b4d]">Dnešná kontrola po uzávierke o 06:00. Nič sa nevytvorí ani neodošle automaticky.</p>
      </div>
      <button type="button" className={btn} disabled={!online||busy} onClick={refresh}>Obnoviť kontrolu</button>
    </div>
    {!online&&<p role="status" className="text-sm">Bez pripojenia. Kontrolu treba obnoviť online.</p>}
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {!active&&!error&&online&&<p role="status" className="text-sm">Overujem objednávky…</p>}
    {online&&active&&<>
      {active.state==="before"&&<p className="text-sm">Výsledok bude dostupný po uzávierke.</p>}
      {active.state==="unverified"&&<p className="text-sm">Niektoré dnešné údaje sú nejednoznačné, preto nezobrazujem upozornenia.</p>}
      {active.state==="ready"&&<>
        {!active.rows.length&&<p className="text-sm">Medzi overenými údajmi nie je žiadna chýbajúca pravidelná objednávka.</p>}
        {!active.canInfer&&<p className="text-sm">História nie je dosť spoľahlivá na návrhy; zobrazujú sa iba nastavené pravidlá.</p>}
        {!!active.rows.length&&<ul className="divide-y divide-[#d7e4dc] rounded-lg border border-[#d7e4dc]">
          {active.rows.map(row=><li key={row.venue} className="p-3 text-sm">
            <p className="font-bold">{row.venue}</p>
            {row.reason==="scheduled"?<p>Nastavený deň objednávky; dnes bez objednávky.</p>:
              <p>Na overenie: potvrdená dodávka v rovnaký deň týždňa {row.dates.length}× za posledné 4 týždne
                {" ("+row.dates.map(d=>fmt.format(new Date(d+"T00:00:00Z"))).join(", ")+")."}</p>}
          </li>)}
        </ul>}
      </>}
    </>}
    {!compact&&<details onToggle={e=>setManage(e.currentTarget.open)} className="rounded-lg border border-[#d7e4dc] p-3">
      <summary className="cursor-pointer text-sm font-bold">Nastaviť pravidelné dni</summary>
      {manage&&<div className="mt-3 space-y-2">
        <p className="text-sm">Vyber dni, na ktoré prevádzka zvyčajne objednáva dodávku. Bez vlastného nastavenia sa návrhy odvodia z potvrdených dodávok, nie zo starých objednávok.</p>
        {settingsError&&<p role="alert" className="text-sm text-red-800">{settingsError}</p>}
        {saved&&<p role="status" className="text-sm">{saved}</p>}
        {settings?<form className="space-y-2" onSubmit={e=>{e.preventDefault();void save(days);}}>
          <label className="grid gap-1 text-sm font-semibold">Prevádzka
            <select className="rounded-lg border border-[#adc3b6] p-2 text-base" value={venue} disabled={!online||busy} onChange={e=>{
              const name=e.target.value;
              setVenue(name);setDays(settings.venues.find(r=>r.venue===name)?.days??[]);setSaved("");setSettingsError("");
            }}>
              <option value="">Vyber prevádzku</option>
              {settings.venues.map(r=><option key={r.venue}>{r.venue}</option>)}
            </select>
          </label>
          {venue&&<fieldset disabled={!online||busy} className="space-y-2">
            <legend className="text-sm font-bold">Očakávané dni dodávky</legend>
            <div className="flex flex-wrap gap-2">
              {weekdays.map((label,i)=><label key={label} className="flex items-center gap-1 rounded border border-[#d7e4dc] p-2 text-sm">
                <input type="checkbox" aria-label={fullDays[i]} checked={days.includes(i+1)} onChange={e=>{
                  const checked=e.target.checked;setDays(prev=>checked?[...prev,i+1]:prev.filter(d=>d!==i+1));setSaved("");
                }}/>{label}
              </label>)}
            </div>
            <p className="text-xs">Uloženie bez vybratého dňa vypne upozornenia pre túto prevádzku.</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={btn}>Uložiť dni</button>
              <button type="button" className={btn} onClick={()=>{void save(null);}} >Použiť históriu namiesto pravidla</button>
            </div>
          </fieldset>}
        </form>:online&&!settingsError&&<p className="text-sm">Načítavam prevádzky…</p>}
      </div>}
    </details>}
  </section>;
}
