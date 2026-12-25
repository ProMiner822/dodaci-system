type Venue={name:string;current:{delivered:number;free:number;notes:number};previous:{delivered:number;free:number;notes:number};issues:number;previousIssues:number};
type Report={venues:Venue[];issues:number;previousIssues:number;historyBounded:boolean};
export type TrendState="up"|"down"|"same"|"no-baseline"|"no-current"|"uncertain";
export type TrendRow=Venue&{state:TrendState;delta:number;percent:number|null};
export function ownerTrends(report:Report){
  const anonymous=report.issues>report.venues.reduce((n,v)=>n+v.issues,0)||
    report.previousIssues>report.venues.reduce((n,v)=>n+v.previousIssues,0);
  const overallUncertain=report.historyBounded||anonymous;
  const rows:TrendRow[]=report.venues.filter(v=>v.current.notes||v.previous.notes||v.issues||v.previousIssues).map(v=>{
    const current=v.current.delivered,previous=v.previous.delivered,delta=current-previous;
    const uncertain=overallUncertain||v.issues>0||v.previousIssues>0;
    const state:TrendState=uncertain?"uncertain":previous===0&&current>0?"no-baseline":previous>0&&current===0?"no-current":delta>0?"up":delta<0?"down":"same";
    return {...v,state,delta,percent:uncertain||previous===0?null:delta/previous*100};
  }).sort((a,b)=>Math.max(b.current.delivered,b.previous.delivered)-Math.max(a.current.delivered,a.previous.delivered)||a.name.localeCompare(b.name,"sk"));
  const counts=rows.reduce((a,r)=>({...a,[r.state]:a[r.state]+1}),{up:0,down:0,same:0,"no-baseline":0,"no-current":0,uncertain:0});
  return {rows,overallUncertain,counts};
}
