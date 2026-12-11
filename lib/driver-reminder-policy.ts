const clock=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Bratislava",hour:"2-digit",hourCycle:"h23"});
export function reminderHour(now:Date){
  const hour=Number(clock.format(now));
  return hour>=13?hour:null;
}
export function missingDeliveryNotes(rows:ReadonlyArray<{state:string}>){
  return rows.reduce((count,row)=>count+Number(row.state!=="sent"),0);
}
export function isDriverPushEndpoint(raw:string){
  try{
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||u.search||u.pathname.length<4)return false;
    if(u.hostname==="fcm.googleapis.com")return u.pathname.startsWith("/fcm/send/")||u.pathname.startsWith("/wp/");
    return u.hostname==="web.push.apple.com"||u.hostname.endsWith(".push.apple.com")||
      u.hostname==="updates.push.services.mozilla.com"||u.hostname==="push.services.mozilla.com";
  }catch{return false;}
}
