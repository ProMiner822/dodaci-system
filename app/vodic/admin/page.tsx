import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {portalCookie,portalSession} from "@/lib/driver-portal";
import {driverToday} from "@/lib/driver-route";
import AdminDashboard from "./dashboard";
import "./admin.css";

export const dynamic="force-dynamic";
export const metadata={title:"Riadiaci panel | Tropik",robots:{index:false,follow:false}};

export default async function AdminPage(){
  const actor=await portalSession((await cookies()).get(portalCookie)?.value);
  if(!actor||actor.role!=="owner")redirect("/vodic");
  return <AdminDashboard today={driverToday()} displayName={actor.name}/>;
}
