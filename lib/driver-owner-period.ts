import {driverToday} from "./driver-route";
import {normalizeVenue} from "./driver-route-records";
import {readOwnerLedger} from "./driver-owner-ledger";
import type {LedgerDoc,LedgerIssue} from "./driver-owner-ledger";

export type PeriodKind="week"|"month";
type Range={from:string;to:string};
type Totals={paid:number;free:number;delivered:number;grossCents:number;notes:number};
type Venue={name:string;current:Totals;previous:Totals;issues:number;previousIssues:number};
const duration=86400000;
const fmt=(d:Date)=>d.toISOString().slice(0,10);
const at=(s:string)=>new Date(s+"T00:00:00.000Z");
const shift=(s:string,n:number)=>fmt(new Date(at(s).getTime()+n*duration));
const min=(a:string,b:string)=>a<b?a:b;
function valid(date:string){
  return /^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(at(date).getTime())&&fmt(at(date))===date;
}
const totals=():Totals=>({paid:0,free:0,delivered:0,grossCents:0,notes:0});
function add(value:Totals,doc:LedgerDoc){
  value.paid+=doc.paid;value.free+=doc.free;value.delivered+=doc.paid+doc.free;value.grossCents+=doc.grossCents;value.notes++;
}

export function ownerPeriodRanges(kind:PeriodKind,date:string,today=driverToday()){
  if(!valid(date)||date>today||date<shift(today,-89))return null;
  let start:string,end:string,prior:string,priorEnd:string;
  if(kind==="week"){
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
  const ledger=await readOwnerLedger(ranges.previous.from,ranges.current.to);
  const currentTotals=totals(),previousTotals=totals();
  let issues=0,previousIssues=0;
  const rows=new Map<string,Venue>();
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
    }else if(inRange(ranges.previous,doc.date)){
      add(previousTotals,doc);add(row(doc.venue).previous,doc);
    }
  }
  function note(issue:LedgerIssue){
    if(inRange(ranges.current,issue.date)){
      issues++;if(issue.venue)row(issue.venue).issues++;
    }else if(inRange(ranges.previous,issue.date)){
      previousIssues++;if(issue.venue)row(issue.venue).previousIssues++;
    }
  }
  ledger.unresolved.forEach(note);
  return {kind,date,...ranges,currentTotals,previousTotals,issues,previousIssues,historyBounded:ledger.historyBounded,
    venues:[...rows.values()].sort((a,b)=>b.current.grossCents-a.current.grossCents||b.previous.grossCents-a.previous.grossCents||a.name.localeCompare(b.name,"sk"))};
}
