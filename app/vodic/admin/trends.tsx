"use client";
import {useState} from "react";
import type {ownerPeriodReport} from "@/lib/driver-owner-period";
import {ownerTrends,type TrendState,type TrendRow} from "@/lib/driver-owner-trends";
import {Icon} from "./design";
type Period=Awaited<ReturnType<typeof ownerPeriodReport>>;
type Filter="all"|"up"|"down"|"no-current"|"no-baseline"|"uncertain"|"same";
const num=(n:number)=>n.toLocaleString("sk-SK");
const dates=(s:string)=>new Intl.DateTimeFormat("sk-SK",{day:"numeric",month:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(s+"T00:00:00Z"));
const states:Record<TrendState,{label:string;icon:string;color:string}>={
 up:{label:"Rast",icon:"↑",color:"up"},down:{label:"Pokles",icon:"↓",color:"down"},same:{label:"Bez zmeny",icon:"=",color:"same"},
 "no-baseline":{label:"Bez predošlého odberu",icon:"+",color:"neutral"},
 "no-current":{label:"Bez odberu v období",icon:"↓",color:"down"},uncertain:{label:"Na overenie",icon:"!",color:"uncertain"},
};
const filters:[Filter,string][]=[["all","Všetky"],["up","Rast"],["down","Pokles"],["no-current","Bez odberu"],["no-baseline","Bez predošlého"],["same","Bez zmeny"],["uncertain","Na overenie"]];
function delta(row:TrendRow){
 if(row.state==="uncertain")return "—";
 return (row.delta>0?"+":"")+num(row.delta)+" ks";
}
function percentage(row:TrendRow){
 if(row.percent===null)return "—";
 const value=Math.round(row.percent*10)/10;
 if(Object.is(value,-0)||value===0)return row.delta===0?"0 %":row.delta>0?"< +0,1 %":"< 0,1 % pokles";
 return (value>0?"+":"")+value.toLocaleString("sk-SK")+" %";
}
export function CustomerTrends({p}:{p:Period}){
 const [filter,setFilter]=useState<Filter>("all"),[query,setQuery]=useState(""),[sort,setSort]=useState("volume");
 const t=ownerTrends(p),c=t.counts;
 const rows=t.rows.filter(r=>(filter==="all"||r.state===filter)&&r.name.toLocaleLowerCase("sk").includes(query.trim().toLocaleLowerCase("sk")));
 if(sort!=="volume")rows.sort((a,b)=>a.state==="uncertain"&&b.state!=="uncertain"?1:b.state==="uncertain"&&a.state!=="uncertain"?-1:
   (sort==="up"?b.delta-a.delta:a.delta-b.delta)||a.name.localeCompare(b.name,"sk"));
 const noData=p.currentTotals.notes===0||p.previousTotals.notes===0;
 return <div className="tp-trends">
   <div className="tp-trend-dates"><div><span>Aktuálne obdobie</span><b>{dates(p.current.from)} – {dates(p.current.to)}</b><strong>{num(p.currentTotals.delivered)} ks</strong></div><div><span>Predošlé obdobie</span><b>{dates(p.previous.from)} – {dates(p.previous.to)}</b><strong>{num(p.previousTotals.delivered)} ks</strong></div></div>
   {(p.issues>0||p.previousIssues>0||p.historyBounded)&&<p className="tp-state error" role="status">Niektoré doklady treba overiť. {t.overallUncertain?"Porovnania nie sú spoľahlivo dostupné; zobrazené sú len doložené kusy.":"Pri dotknutých prevádzkach sa trend nevypočíta."}</p>}
   {noData&&<p className="tp-state" role="status">V jednom z období nie sú dohľadateľné potvrdené dodacie listy. Nula v evidencii nemusí znamenať nulovú spotrebu.</p>}
   <div className="tp-trend-kpis">
    {([["up","Rastúci odber",c.up,"↑"],["down","Klesajúci odber",c.down,"↓"],["no-current","Bez odberu",c["no-current"],"○"],["no-baseline","Bez predošlého odberu",c["no-baseline"],"+"]] as const).map(([v,label,count,sign])=><button key={v} type="button" className={"tp-trend-kpi "+v+(filter===v?" active":"")} aria-pressed={filter===v} onClick={()=>setFilter(f=>f===v?"all":v)}><span><i>{sign}</i>{label}</span><strong>{count}</strong><small>prevádzok</small></button>)}
   </div>
   <section className="tp-panel"><div className="tp-panel-head"><div><h2>Odber podľa prevádzok</h2><p>Skutočne dodané kusy vrátane grátis. Rovnaký počet celých dní; stĺpce porovnávajú odber v rámci každej prevádzky.</p></div></div>
    <div className="tp-controls tp-trend-controls"><label className="tp-search"><Icon name="search" size={17}/><input aria-label="Hľadať prevádzku" placeholder="Hľadať prevádzku" value={query} onChange={e=>setQuery(e.target.value)}/></label>
     <label className="tp-trend-sort"><span>Zoradiť</span><select className="tp-select" aria-label="Zoradenie trendov" value={sort} onChange={e=>setSort(e.target.value)}><option value="volume">Najväčší odber</option><option value="up">Najväčší rast v ks</option><option value="down">Najväčší pokles v ks</option></select></label></div>
    <div className="tp-trend-filters" aria-label="Filtrovať trend">{filters.map(([v,label])=><button key={v} aria-pressed={filter===v} className={filter===v?"selected":""} onClick={()=>setFilter(v)}>{label}{v==="uncertain"&&c.uncertain>0?" ("+c.uncertain+")":""}</button>)}</div>
    <div className="tp-trend-legend"><span><i className="now"/>Aktuálne</span><span><i/>Predošlé</span><span>{rows.length} z {t.rows.length}</span></div>
    {rows.length?<div className="tp-trend-list">{rows.map(r=>{
      const st=states[r.state],max=Math.max(1,r.current.delivered,r.previous.delivered);
      return <article className="tp-trend-row" key={r.name}><div className="tp-trend-row-title"><h3>{r.name}</h3><span className={"tp-trend-tag "+st.color}>{st.icon} {st.label}</span></div>
       <div className="tp-trend-row-body"><div className="tp-trend-pairs">
        <div><span>Aktuálne</span><div className="tp-trend-bar"><i className="now" style={{width:r.current.delivered/max*100+"%"}}/></div><b>{num(r.current.delivered)} ks</b></div>
        <div><span>Predošlé</span><div className="tp-trend-bar"><i style={{width:r.previous.delivered/max*100+"%"}}/></div><b>{num(r.previous.delivered)} ks</b></div>
       </div><div className={"tp-trend-change "+st.color}><small>Rozdiel</small><strong>{delta(r)}</strong><span>{percentage(r)}</span></div></div>
       <p>Grátis: {num(r.current.free)} / {num(r.previous.free)} ks · DL: {r.current.notes} / {r.previous.notes}{r.state==="uncertain"?" · neúplné údaje":""}</p>
      </article>
    })}</div>:<p className="tp-empty">Pre tento výber nie sú dohľadateľné prevádzky.</p>}
   </section>
   <p className="tp-trend-note">Údaje vyjadrujú odber z Tropiku, nie skutočnú spotrebu v kuchyni. Sviatky, zatvorené prevádzky alebo zmeny rozvozov môžu trend ovplyvniť.</p>
 </div>;
}
