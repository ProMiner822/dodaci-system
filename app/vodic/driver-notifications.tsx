"use client";
import {useEffect,useState} from "react";
const path="/api/vodic-upozornenia";
type Config={available:boolean;publicKey?:string;fingerprint?:string|null};
const supported=()=>typeof window!=="undefined"&&"Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;
async function request<T>(body?:object):Promise<T>{
  const r=await fetch(path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await r.json();
  if(!r.ok)throw Error(data.error||"Upozornenia sa nepodarilo nastaviť.");
  return data as T;
}
async function endpointHash(endpoint:string){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(endpoint));
  return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,"0")).join("");
}
const registration=()=>navigator.serviceWorker.register("/sw.js");
const appKey=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));

export function DriverNotifications(){
  const [config,setConfig]=useState<Config|null>(null),[active,setActive]=useState(false),[inFlight,setInFlight]=useState(false),[message,setMessage]=useState("");
  useEffect(()=>{
    let cancelled=false;
    void request<Config>().then(async cfg=>{
      if(cancelled)return;
      setConfig(cfg);
      if(!cfg.available||!supported()||Notification.permission!=="granted"||!cfg.fingerprint)return;
      const reg=await navigator.serviceWorker.getRegistration("/vodic");
      const sub=await reg?.pushManager.getSubscription();
      const matches=!!sub&&await endpointHash(sub.endpoint)===cfg.fingerprint;
      if(!cancelled)setActive(matches);
    }).catch(()=>{});
    return ()=>{cancelled=true;};
  },[]);
  if(!config?.available)return null;
  async function toggle(){
    if(!config?.publicKey||inFlight)return;
    if(!supported()){
      setMessage("Na iPhone pridaj Rozvoz na plochu a otvor ho cez jeho ikonu. Na Androide použi podporovaný prehliadač.");
      return;
    }
    setMessage("");setInFlight(true);
    try{
      if(active){
        const reg=await navigator.serviceWorker.getRegistration("/vodic");
        const sub=await reg?.pushManager.getSubscription();
        if(sub){
          await request({action:"disable",endpoint:sub.endpoint});
          await sub.unsubscribe();
        }
        setActive(false);
        return;
      }
      // Request permission straight from the user's tap, especially on iOS.
      if(await Notification.requestPermission()!=="granted"){
        setMessage("Ak chceš pripomienky, povoľ upozornenia Rozvozu v nastaveniach telefónu alebo prehliadača.");
        return;
      }
      const reg=await registration();
      const ready=reg.active?reg:await navigator.serviceWorker.ready;
      let sub=await ready.pushManager.getSubscription();
      if(!sub)sub=await ready.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:appKey(config.publicKey)});
      const value=sub.toJSON();
      await request({action:"subscribe",subscription:{endpoint:value.endpoint,keys:value.keys}});
      setActive(true);
    }catch(e){setMessage(e instanceof Error?e.message:"Nastavenie upozornení sa nepodarilo.");}
    finally{setInFlight(false);}
  }
  async function sendTest(){
    if(!active||inFlight)return;
    setMessage("");setInFlight(true);
    try{
      const reg=await navigator.serviceWorker.getRegistration("/vodic");
      const sub=await reg?.pushManager.getSubscription();
      if(!reg||!sub)throw Error("Najprv zapni pripomienky na tomto telefóne.");
      // Check for the worker version that recognizes the dedicated test payload.
      await reg.update();
      const worker=reg.active;
      if(!worker)throw Error("Zavri Rozvoz, otvor ho z ikony na ploche a skús to znova.");
      const ready=await new Promise<boolean>(resolve=>{
        const channel=new MessageChannel();
        const finish=(ok:boolean)=>{clearTimeout(timer);channel.port1.close();resolve(ok);};
        const timer=window.setTimeout(()=>finish(false),2500);
        channel.port1.onmessage=(event)=>finish(event.data==="driver-test-ready");
        worker.postMessage("driver-test-ready",[channel.port2]);
      });
      if(!ready)throw Error("Zavri Rozvoz, otvor ho z ikony na ploche a skús to znova.");
      await request({action:"test",endpoint:sub.endpoint});
      setMessage("Skúšobná správa odoslaná. Skontroluj upozornenia na telefóne.");
    }catch(e){setMessage(e instanceof Error?e.message:"Skúšobnú správu sa nepodarilo odoslať.");}
    finally{setInFlight(false);}
  }
  return <div className="space-y-1 text-sm">
    <button type="button" className="underline" disabled={inFlight} onClick={()=>void toggle()}>
      {inFlight?"Ukladám…":active?"Vypnúť pripomienky na tomto telefóne":"Zapnúť pripomienky dodacích listov"}
    </button>
    {active&&<button type="button" className="block underline" disabled={inFlight} onClick={()=>void sendTest()}>
      Poslať skúšobnú notifikáciu
    </button>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
