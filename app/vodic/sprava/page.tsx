import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth";
import SetupAccounts from "./setup";

export const dynamic="force-dynamic";
export const metadata={title:"Prístupy vodičov | Tropic",robots:{index:false,follow:false}};
export default async function SetupPage(){
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token||!await verifyToken(token))redirect("/login");
  return <SetupAccounts />;
}
