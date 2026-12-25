import {OWNER_PURCHASE_CENTS,ownerDocFinance} from "./driver-owner-finance";
import {driverToday} from "./driver-route";
import {normalizeVenue} from "./driver-route-records";
import {readOwnerLedger} from "./driver-owner-ledger";
import type {LedgerDoc,LedgerIssue} from "./driver-owner-ledger";

export type PeriodKind="day"|"week"|"month"|"rolling7"|"rolling28";
type Range={from:string;to:string};
type Totals={paid:number;free:number;delivered:number;grossCents:number;notes:number;netCents:number;vatCents:number;purchaseCents:number;marginCents:number;financeIssues:number};
type Venue={name:string;current:Totals;previous:Totals;issues:number;previousIssues:number};
const duration=86400000;
const fmt=(d:Date)=>d.toISOString().slice(0,10);
const at=(s:string)=>new Date(s+"T00:00:00.000Z");
const shift=(s:string,n:number)=>fmt(new Date(at(s).getTime()+n*duration));
const min=(a:string,b:string)=>a<b?a:b;
function valid(date:string){
  return /^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(at(date).getTime())&&fmt(at(date))===date;
}
const totals=():Totals=>({paid:0,free:0,delivered:0,grossCents:0,notes:0,netCents:0,vatCents:0,purchaseCents:0,marginCents:0,financeIssues:0});
function add(value:Totals,doc:LedgerDoc){
  value.paid+=doc.paid;value.free+=doc.free;value.delivered+=doc.paid+doc.free;value.grossCents+=doc.grossCents;value.notes++;
  const f=ownerDocFinance(doc);
  if(!f){value.financeIssues++;return;}
  value.netCents+=f.netCents;value.vatCents+=f.vatCents;value.purchaseCents+=f.purchaseCents;value.marginCents+=f.marginCents;
}

export function ownerPeriodRanges(kind:PeriodKind,date:string,today=driverToday()){
  if(!valid(date)||date>today||date<shift(today,-89))return null;
  let start:string,end:string,prior:string,priorEnd:string;
  if(kind==="rolling7"||kind==="rolling28"){
    if(date>=today)return null; // Only fully elapsed local calendar days.
    const days=kind==="rolling7"?7:28;
    return {current:{from:shift(date,1-days),to:date},previous:{from:shift(date,1-2*days),to:shift(date,-days)},inProgress:false};
  }else if(kind==="day"){
    start=date;end=date;prior=shift(date,-1);priorEnd=prior;
  }else if(kind==="week"){
    start=shift(date,-((at(date).getUTCDay()+6)%7));
    end=shift(start,6);
    prior=shift(start,-7);priorEnd=shift(start,-1);
  }else if(kind==="month"){
    const d=at(date),y=d.getUTCFullYear(),m=d.getUTCMonth();
    start=fmt(new Date(Date.UTC(y,m,1)));end=fmt(new Date(Date.UTC(y,m+1,0)));
    prior=fmt(new Date(Date.UTC(y,m-1,1)));priorEnd=shift(start,-1);
  }else return null;
  const inProgress=today<=end;
  const current:Range={from:start,to:min(today,end)};
  const elapsedDays=Math.round((at(current.to).getTime()-at(start).getTime())/duration);
  const previous:Range={from:prior,to:inProgress?min(shift(prior,elapsedDays),priorEnd):priorEnd};
  return {current,previous,inProgress};
}
type Ranges=NonNullable<ReturnType<typeof ownerPeriodRanges>>;

export async function ownerPeriodReport(kind:PeriodKind,date:string,ranges:Ranges){
  return summarizeOwnerPeriod(kind,date,ranges,await readOwnerLedger(ranges.previous.from,ranges.current.to));
}

export function summarizeOwnerPeriod(kind:PeriodKind,date:string,ranges:Ranges,ledger:Awaited<ReturnType<typeof readOwnerLedger>>){
  const currentTotals=totals(),previousTotals=totals();
  let issues=0,previousIssues=0;
  const rows=new Map<string,Venue>();
  const days=new Map<string,{date:string;totals:Totals;issues:number}>();
  for(let key=ranges.current.from;key<=ranges.current.to;key=shift(key,1))days.set(key,{date:key,totals:totals(),issues:0});
  const row=(name:string)=>{
    const key=normalizeVenue(name), existing=rows.get(key);
    if(existing)return existing;
    const value={name,current:totals(),previous:totals(),issues:0,previousIssues:0};
    rows.set(key,value);return value;
  };
  const inRange=(range:Range,date:string)=>range.from<=date&&date<=range.to;
  for(const doc of ledger.docs){
    if(inRange(ranges.current,doc.date)){
      add(currentTotals,doc);add(row(doc.venue).current,doc);
      const day=days.get(doc.date);if(day)add(day.totals,doc);
    }else if(inRange(ranges.previous,doc.date)){
      add(previousTotals,doc);add(row(doc.venue).previous,doc);
    }
  }
  function note(issue:LedgerIssue){
    if(inRange(ranges.current,issue.date)){
      issues++;if(issue.venue)row(issue.venue).issues++;
      const day=days.get(issue.date);if(day)day.issues++;
    }else if(inRange(ranges.previous,issue.date)){
      previousIssues++;if(issue.venue)row(issue.venue).previousIssues++;
    }
  }
  ledger.unresolved.forEach(note);
  return {kind,date,purchaseUnitCents:OWNER_PURCHASE_CENTS,...ranges,currentTotals,previousTotals,issues,previousIssues,historyBounded:ledger.historyBounded,
    days:[...days.values()],venues:[...rows.values()].sort((a,b)=>b.current.grossCents-a.current.grossCents||b.previous.grossCents-a.previous.grossCents||a.name.localeCompare(b.name,"sk"))};
}
