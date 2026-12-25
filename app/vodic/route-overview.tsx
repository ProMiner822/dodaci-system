"use client";
import {useState} from "react";
import {Icon} from "./admin/design";
type Point = readonly [number,number];
const lamac:Point=[48.1858,17.0483];
const stopsAt:Record<string,Point>={
  "edokin cubicon":[48.1549,17.0631],
  "edokin blumental":[48.1527,17.1194],
  "moggcafe":[48.1274,17.1134],
  "yamyam":[48.1237,17.1003],
  "burrito fellas":[48.1527,17.1194],
};
const normalize=(v:string)=>v.trim().toLocaleLowerCase("sk").normalize("NFD").replace(/\p{Diacritic}/gu,"").replace(/\s+/gu," ");
function distance(a:Point,b:Point){
  const d=Math.PI/180;
  const h=Math.sin((b[0]-a[0])*d/2)**2+Math.cos(a[0]*d)*Math.cos(b[0]*d)*Math.sin((b[1]-a[1])*d/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}
export function etaEstimate(origin:Point,venues:string[]){
  const coords=venues.map(v=>stopsAt[normalize(v)]);
  if(coords.some(p=>!p))return {minutes:venues.length*12,rough:true};
  const pool=[...coords];let at=origin,result=0;
  while(pool.length){
    let idx=0;
    for(let i=1;i<pool.length;i++)if(distance(at,pool[i])<distance(at,pool[idx]))idx=i;
    const dest=pool.splice(idx,1)[0],km=distance(at,dest);
    result+=(km<.08?0:Math.ceil(km*1.45*60/27)+2)+4;at=dest;
  }
  return {minutes:result,rough:false};
}
export function RouteOverview({venues,done,remaining,orderCount,totalQty}:{venues:string[];done?:number;remaining?:string[];orderCount?:number;totalQty?:number}){
  const [origin,setOrigin]=useState<Point>(lamac),[gps,setGps]=useState("");
  const handled=Math.min(venues.length,done??0);
  const plan=etaEstimate(origin,remaining??venues.slice(handled));
  const min=plan.minutes,eta=min>=60?Math.floor(min/60)+" h "+(min%60)+" min":min+" min";
  const update=()=>{
    if(!navigator.geolocation){setGps("Poloha nie je dostupná.");return;}
    setGps("Načítavam polohu…");
    navigator.geolocation.getCurrentPosition(({coords})=>{
      const here:Point=[coords.latitude,coords.longitude];
      if(distance(here,lamac)>70){setOrigin(lamac);setGps("Poloha je mimo oblasti. Odhad zostáva z Lamača.");return;}
      setOrigin(here);setGps("Odhad z tvojej polohy.");
    },()=>setGps("Polohu sa nepodarilo získať. Odhad zostáva z posledného bodu."),{timeout:8000,maximumAge:60000});
  };
  return <div className="space-y-2">
    <section className="dv-progress-card" aria-label="Priebeh rozvozu">
      <div className="dv-progress-top"><span>Priebeh rozvozu</span><Icon name="truck" size={23}/></div>
      <div className="dv-progress-metrics">
        <div><strong>{done===undefined?venues.length:handled}<small>{done!==undefined?"/"+venues.length:""}</small></strong><span>{done===undefined?"Zastávky v pláne":"Potvrdené zastávky"}</span></div>
        <div><strong>{totalQty===undefined?eta:totalQty}<small>{totalQty!==undefined?" ks":""}</small></strong><span>{totalQty===undefined?"Odhad do konca":"Kusy v pláne"}</span></div>
      </div>
      {done!==undefined&&<div className="dv-progress-track" role="progressbar" aria-label="Potvrdené zastávky" aria-valuenow={handled} aria-valuemin={0} aria-valuemax={venues.length||1}><span style={{width:venues.length?handled/venues.length*100+"%":"0%"}}/></div>}
      <div className="dv-progress-footer"><span>{orderCount!==undefined?"Objednávky: "+orderCount:""}</span>{totalQty!==undefined&&<span>Odhad do konca: {min?"cca ":""}{eta}</span>}</div>
    </section>
    {min>0&&<>
      {!plan.rough&&<button type="button" className="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-semibold" onClick={update}>Použiť moju polohu</button>}
      <p className="text-xs text-[#4b6155]" role="status">{plan.rough?"Hrubý odhad podľa počtu zastávok (12 min na jednu), nie podľa trasy.":(gps||"Odhad z Lamača.")+" Bez aktuálnej dopravy, s rezervou na odovzdanie. Poloha sa neukladá ani neposiela."}</p>
    </>}
  </div>;
}
