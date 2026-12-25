// Display-only quantities from confirmed delivery documents. Missing or
// conflicting document metadata must never be replaced with ordered amounts.
export type RideState="sent"|"sending"|"review"|"missing"|"handover";
export type RideActual={paid:number;free:number;documents:number};
export type RideRow={venue:string;qty:number;state:RideState;handover?:{delivered:number;free:number;at:number;reason:string}};
export type RideQuantity={venue:string;actual:RideActual|null};
type LegacyItem={company:string;status?:string;deliveryNumber?:unknown;quantity?:unknown;freeQuantity?:unknown};
const count=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0&&n<=100000;
export function legacyActuals(items:LegacyItem[],normalize:(name:string)=>string){
  const groups=new Map<string,Map<string,RideActual>>();
  const bad=new Set<string>(),numbers=new Map<string,{key:string;paid:number;free:number}>();
  for(const item of items){
    if(item.status==="failed")continue;
    const key=normalize(item.company);
    if(!groups.has(key))groups.set(key,new Map());
    const number=item.deliveryNumber;
    if((item.status!==undefined&&item.status!=="sent")||typeof number!=="string"||!number.trim()||!count(item.quantity)||!count(item.freeQuantity)||item.quantity+item.freeQuantity>100000){
      bad.add(key);continue;
    }
    const prior=numbers.get(number);
    if(prior&&(prior.key!==key||prior.paid!==item.quantity||prior.free!==item.freeQuantity)){
      bad.add(prior.key);bad.add(key);continue;
    }
    numbers.set(number,{key,paid:item.quantity,free:item.freeQuantity});
    groups.get(key)!.set(number,{paid:item.quantity,free:item.freeQuantity,documents:1});
  }
  return new Map([...groups].map(([key,docs])=>[key,bad.has(key)||!docs.size?null:
    [...docs.values()].reduce((a,b)=>({paid:a.paid+b.paid,free:a.free+b.free,documents:a.documents+1}),{paid:0,free:0,documents:0})]));
}
export function actualForStop(state:RideState,record:{state:string;sale?:{paid:number;free:number}}|undefined,legacy:RideActual|null|undefined):RideActual|null{
  if(state!=="sent")return null;
  if(record?.state==="sent"){
    if(legacy!==undefined||!record.sale||!count(record.sale.paid)||!count(record.sale.free)||record.sale.paid+record.sale.free>100000)return null;
    return {paid:record.sale.paid,free:record.sale.free,documents:1};
  }
  return legacy??null;
}
export function summarizeRide(rows:RideRow[],quantities:RideQuantity[],undelivered:string[]=[]){
  const byVenue=new Map(quantities.map(r=>[r.venue,r.actual]));
  const missed=new Set(undelivered);
  const details=rows.map(row=>{
    const actual=row.state==="sent"?byVenue.get(row.venue)??null:null;
    const reported=row.state==="handover"&&row.handover?row.handover.delivered:null;
    const total=actual?actual.paid+actual.free:reported!==null?reported:row.state==="missing"&&missed.has(row.venue)?0:null;
    return {...row,actual,reported,total,difference:total===null?null:total-row.qty};
  });
  const result=details.reduce((a,r)=>({
    planned:a.planned+r.qty,paid:a.paid+(r.actual?.paid??0),free:a.free+(r.actual?.free??0),
    documents:a.documents+(r.actual?.documents??0),sent:a.sent+(r.state==="sent"?1:0),
    unknown:a.unknown+(r.state==="sent"&&!r.actual?1:0),
    unsigned:a.unsigned+(r.reported??0),unsignedStops:a.unsignedStops+Number(r.state==="handover"),
  }),{planned:0,paid:0,free:0,documents:0,sent:0,unknown:0,unsigned:0,unsignedStops:0});
  return {...result,physical:result.paid+result.free,details,
    differences:details.filter(r=>r.difference!==null&&r.difference!==0)};
}
