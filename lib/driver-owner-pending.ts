import {driverToday} from "./driver-route";
import {ownerRouteRecordRange,latestHandover,routeState} from "./driver-route-records";
export async function ownerPendingHandovers(today=driverToday()){
  const from=new Date(Date.parse(today+"T00:00:00Z")-89*86400000).toISOString().slice(0,10);
  const routes=await ownerRouteRecordRange(from,today);
  const rows=routes.flatMap(({date,record})=>{
    if(!record?.venue)return [];
    const handover=latestHandover(record),state=routeState(record);
    if(!handover||state==="sent")return [];
    return [{date,venue:record.venue,state,handover,termsCaptured:!!record.handoverTerms}];
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.venue.localeCompare(b.venue,"sk"));
  return {from,to:today,rows,issues:routes.filter(r=>!r.record).length};
}
