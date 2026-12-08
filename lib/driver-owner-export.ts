import {driverToday} from "./driver-route";
import {readBillingDocs} from "./driver-owner-billing";

export function monthlyExportRange(month:string,today=driverToday()){
  if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))return null;
  const todayDate=new Date(today+"T00:00:00Z");
  const min=new Date(Date.UTC(todayDate.getUTCFullYear(),todayDate.getUTCMonth()-3,1)).toISOString().slice(0,7);
  const [y,m]=month.split("-").map(Number);
  if(month>today.slice(0,7)||month<min)return null;
  const from=month+"-01";
  const monthEnd=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
  return {from,to:monthEnd>today?today:monthEnd};
}

// CSV quoting alone does not stop cells that a spreadsheet interprets as
// formulas. Neutralize untrusted text before escaping the visible column.
const cell=(raw:string|number)=>{
  if(typeof raw==="number")return String(raw);
  const cleaned=raw.replace(/[\x00-\x1f\x7f-\x9f]/g," ");
  const safe=/^[\s\u200b-\u200f\u202a-\u202e\u2060-\u206f]*[=+\-@＝＋－＠]/u.test(cleaned)?"'"+cleaned:cleaned;
  return '"'+safe.replace(/"/g,'""')+'"';
};
const amount=(cents:number)=>String(Math.floor(cents/100))+","+String(cents%100).padStart(2,"0");
export async function accountingCsv(range:{from:string;to:string}){
  const b=await readBillingDocs(range.from,range.to,true);
  const rows:(string|number)[][]=[[
    "Typ riadka","Dátum dodania","Prevádzka","Číslo dodacieho listu","Platené (ks)","Grátis (ks)",
    "Dodané spolu (ks)","Hodnota s DPH (EUR)","Priradená faktúra","Stav evidencie",
  ]];
  for(const d of b.docs){
    // Prefix digit-only IDs that Excel would round or strip leading zeroes from.
    const invoice=d.invoice&&(/^(?:0\d+|\d{16,})$/.test(d.invoice))?"'"+d.invoice:(d.invoice??"");
    rows.push(["Dodací list",d.date,d.venue,d.number,d.paid,d.free,d.paid+d.free,amount(d.grossCents),invoice,
      d.grossCents===0?"Bez úhrady (nulová suma)":d.invoice?"Priradené v Rozvoze":"Bez priradenej faktúry v Rozvoze"]);
  }
  if(b.unresolved||b.historyBounded)rows.push(["Upozornenie","","","","","","","","",
    "Export môže byť neúplný. Na overenie: "+b.unresolved+(b.historyBounded?"; archív má obmedzený rozsah.":".")]);
  return "\ufeff"+rows.map(row=>row.map(cell).join(";")).join("\r\n")+"\r\n";
}
