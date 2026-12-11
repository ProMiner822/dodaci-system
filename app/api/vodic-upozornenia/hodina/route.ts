import {NextRequest,NextResponse} from "next/server";
import {reminderConfig,schedulerAuthorized,sendHourlyDriverReminder} from "@/lib/driver-reminders";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(r:NextRequest){
  const config=reminderConfig();
  if(!config||!schedulerAuthorized(r.headers.get("authorization"),config.secret))
    return reply({ok:false},403);
  try{return reply({ok:true,result:await sendHourlyDriverReminder(config)});}
  catch{return reply({ok:false},503);}
}
