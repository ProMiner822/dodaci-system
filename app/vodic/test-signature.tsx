"use client";
import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState} from "react";
import type {PointerEvent} from "react";
import {driverAllowsFree,orderGratisDefault} from "@/lib/driver-quantities";
import {readOfflineDraft,removeOfflineDraft,saveOfflineDraft} from "./offline-drafts";
import {withDeadline} from "./request-deadline";
import {Icon} from "./admin/design";
import {HandoverPanel} from "./handover-panel";
import type {HandoverEvent} from "@/lib/driver-route-records";
type Draft={to:string;from:string;subject:string;filename:string;text?:string;body?:{number:string;customer:string;count:string;total:string};historical?:{deliveryDate:string;signatureDate?:string;address:string;priceWithVat:number}};
type State="ready"|"sending"|"sent"|"review";
type LiveQuote={key:string;draft:Draft;proof:string};
const isState=(value:unknown):value is State=>value==="ready"||value==="sending"||value==="sent"||value==="review";
function isLiveDraft(d:unknown):d is Draft{
  if(!d||typeof d!=="object")return false;
  const v=d as Draft;
  return [v.to,v.from,v.subject,v.filename,v.body?.number,v.body?.customer,v.body?.count,v.body?.total]
    .every(value=>typeof value==="string"&&value.trim().length>0);
}
const path="/api/vodic-doklad";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-semibold disabled:opacity-50";
type Stop={date:string;venue:string;ordered:number;plannedFree?:number;orderWriteoff?:number;handover?:HandoverEvent;late?:boolean;latePrice?:number};
type Props={onState:(status:State)=>void;onSendStarted?:()=>void;onSendRejected?:()=>void;stop?:Stop;initial?:State;localKey?:string;online?:boolean;rehearsal?:boolean;onRehearsalConfirmed?:(actual:{paid:number;free:number;documents:number})=>void;onHandover?:(event:HandoverEvent)=>void};
const point=(c:HTMLCanvasElement,x:number,y:number)=>{
  const r=c.getBoundingClientRect();
  return [(x-r.left)*c.width/r.width,(y-r.top)*c.height/r.height] as const;
};
export function RouteSignature({onState,onSendStarted,onSendRejected,stop,initial,localKey,online=true,rehearsal=false,onRehearsalConfirmed,onHandover}:Props){
  const [signing,setSigning]=useState(false),[ink,setInk]=useState(false),[drawing,setDrawing]=useState(false);
  const [draft,setDraft]=useState<Draft|null>(null),[status,setStatus]=useState<State|null>(initial??null);
  const [delivered,setDelivered]=useState(String(stop?.handover?.delivered??stop?.ordered??0)),[free,setFree]=useState(stop?.handover?String(stop.handover.free):orderGratisDefault(stop).value);
  const [allowFree,setAllowFree]=useState(()=>!!stop&&driverAllowsFree(stop.venue));
  const [liveQuote,setLiveQuote]=useState<LiveQuote|null>(null),[draftFailure,setDraftFailure]=useState<{key:string;message:string}|null>(null);
  const [quoteRetry,setQuoteRetry]=useState(0);
  const [local,setLocal]=useState<"saved"|"saving"|"error"|null>(null);
  const [checkFirst,setCheckFirst]=useState(false),[checking,setChecking]=useState(false);
  const [unreachable,setUnreachable]=useState(false),[seenOrdered,setSeenOrdered]=useState(stop?.ordered??0);
  const [signedOrdered,setSignedOrdered]=useState<number|null>(null);
  const endpoint=stop?path+"?"+new URLSearchParams({date:stop.date,venue:stop.venue}):path;
  const label=useId();
  const [preview,setPreview]=useState(""),[approval,setApproval]=useState(false);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const editing=!stop||initial!=="sent"&&(status===null||status==="ready");
  const canvas=useRef<HTMLCanvasElement>(null),active=useRef<number|null>(null);
  const dialog=useRef<HTMLDialogElement>(null),launch=useRef<HTMLButtonElement>(null);
  const pending=useRef(false),statusRead=useRef(false);
  const signedFor=useRef<string|null>(null);
  const identity=stop?JSON.stringify([stop.date,stop.venue]):"";
  const mountedFor=useRef(identity);
  const reviewKey=useRef("");
  const touched=useRef(false),originalSignature=useRef<string|null>(null),writeSerial=useRef(0);
  const confirmedStop=useRef<string|null>(null);
  function applyState(value:State){
    if(stop&&confirmedStop.current===identity&&value!=="sent")return;
    if(stop&&value==="sent")confirmedStop.current=identity;
    setStatus(value);
    if(value!=="ready")setSigning(false);
    if(value==="sent"&&localKey){
      touched.current=true;
      writeSerial.current++;setLocal(null);
      void removeOfflineDraft(localKey).catch(()=>{});
    }
    if(value!=="ready")onState(value);
  }
  async function checkStatus(allowReady=true,showError=allowReady){
    if(rehearsal||statusRead.current)return null;
    statusRead.current=true;
    try{
      const p=await withDeadline(6500,async signal=>{
        const url=stop&&!allowReady?endpoint+"&status=1":endpoint;
        const r=await fetch(url,{cache:"no-store",signal});
        const data=await r.json();
        if(!r.ok||!isState(data.state))throw Error(data.error||"Stav sa nepodarilo overiť.");
        return data;
      });
      setUnreachable(false);
      // A quick read can still say ready while the original request is
      // arriving. Don't re-enable sending on an automatic check.
      if(p.state==="ready"&&!allowReady)return "ready" as const;
      setError("");applyState(p.state);
      setCheckFirst(false);
      if(!stop)setDraft(p.draft);
      else if(p.state==="ready"){
        setAllowFree(p.allowFree===true);setSeenOrdered(p.ordered);
      }
      return p.state as State;
    }catch(e){
      if(showError){
        setError(e instanceof Error&&e.name!=="TimeoutError"?e.message:
          "Stav sa nepodarilo overiť. Skús to znova po pripojení.");
      }
      return null;
    }finally{statusRead.current=false;}
  }
  async function verifyStatus(){
    if(checking||statusRead.current)return;
    setChecking(true);
    try{await checkStatus(!pending.current&&status!=="sending"&&status!=="review",true);}
    finally{setChecking(false);}
  }
  useEffect(()=>{
    if(rehearsal||!stop||initial==="sent"||status==="sent"||!(signing||busy||checkFirst||status==="sending"||status==="review")||!online)return;
    // The device can read confirmation even while Safari is waiting for the
    // POST response. Returning to the installed app resumes a read, not a send.
    let stopped=false;
    let timer:number|undefined;
    let attempts=0;
    async function poll(){
      if(stopped||document.visibilityState==="hidden"||!navigator.onLine)return;
      const result=await checkStatus(false);
      if(!stopped&&!timer&&result!=="sent"&&result!=="review"&&(signing||++attempts<7))
        schedule(signing?6000:4000);
    }
    function schedule(delay:number){
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>{timer=undefined;void poll();},delay);
    }
    function resume(){
      if(document.visibilityState==="hidden")return;
      attempts=0;schedule(250);
    }
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("pageshow",resume);
    if(status!=="review")schedule(1500);
    return ()=>{
      stopped=true;window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("pageshow",resume);
    };
    // Each stop is mounted with its own key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[identity,status,initial,online,signing,busy,checkFirst]);
  function openSignature(){
    if(stop&&(initial==="sent"||confirmedStop.current===identity))return;
    setError("");setSigning(true);
  }
  useEffect(()=>{
    // This GET never generates a document or sends email.
    if(!rehearsal&&!stop&&navigator.onLine)void checkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{
    if(mountedFor.current===identity)return;
    const c=canvas.current;c?.getContext("2d")?.clearRect(0,0,c.width,c.height);
    mountedFor.current=identity;confirmedStop.current=null;touched.current=false;originalSignature.current=null;signedFor.current=null;writeSerial.current++;
    setInk(false);setSigning(false);setDrawing(false);setSignedOrdered(null);setLocal(null);setCheckFirst(false);
    setStatus(initial??null);setAllowFree(!!stop&&driverAllowsFree(stop.venue));
    setSeenOrdered(stop?.ordered??0);setDelivered(String(stop?.handover?.delivered??stop?.ordered??0));setFree(stop?.handover?String(stop.handover.free):orderGratisDefault(stop).value);
    setLiveQuote(null);setDraftFailure(null);setUnreachable(false);setError("");
    // The queue normally keys this component by stop, but also discard stale ink if a parent reuses it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[identity]);
  useEffect(()=>{
    if(initial&&initial!=="ready"){
      if(initial==="sent"){
        confirmedStop.current=identity;touched.current=true;
        writeSerial.current++;setLocal(null);setSigning(false);setError("");
        if(localKey)void removeOfflineDraft(localKey).catch(()=>{});
      }
      if(confirmedStop.current!==identity||initial==="sent")setStatus(initial);
      return;
    }
    if(!localKey)return;
    let cancelled=false;
    void readOfflineDraft(localKey).then(saved=>{
      if(!saved||cancelled||touched.current)return;
      const image=new Image();
      image.onload=()=>{
        if(cancelled||touched.current||!canvas.current)return;
        const c=canvas.current,ctx=c.getContext("2d");if(!ctx||!image.naturalWidth||!image.naturalHeight)return;
        const scale=Math.min(1,(c.width-12)/image.naturalWidth,(c.height-12)/image.naturalHeight);
        const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
        ctx.drawImage(image,(c.width-w)/2,(c.height-h)/2,w,h);
        originalSignature.current=saved.png;signedFor.current=identity;setInk(true);
        if(stop){setDelivered(String(saved.delivered));setFree(String(saved.free));setSignedOrdered(saved.ordered);}
        setLocal("saved");
      };
      image.src=saved.png;
    }).catch(()=>{});
    return ()=>{cancelled=true;};
    // The parent mounts a distinct component for each account and route stop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[localKey,initial,identity]);
  useEffect(()=>{
    if(!stop||touched.current)return;
    setSeenOrdered(stop.ordered);setDelivered(String(stop.handover?.delivered??stop.ordered));
    setFree(stop.handover?String(stop.handover.free):orderGratisDefault(stop).value);
  },[stop?.ordered,stop?.plannedFree,stop?.orderWriteoff,stop?.handover?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if(!preview)return;
    return ()=>URL.revokeObjectURL(preview);
  },[preview]);
  const startStroke=useCallback((c:HTMLCanvasElement,x:number,y:number)=>{
    const ctx=c.getContext("2d");if(!ctx)return;
    touched.current=true;originalSignature.current=null;
    setPreview("");setApproval(false);setDrawing(true);
    ctx.strokeStyle="#153b2c";ctx.lineWidth=5;ctx.lineCap="round";ctx.lineJoin="round";
    ctx.beginPath();ctx.moveTo(...point(c,x,y));
  },[]);
  const extendStroke=useCallback((c:HTMLCanvasElement,x:number,y:number)=>{
    const ctx=c.getContext("2d");if(!ctx)return;
    ctx.lineTo(...point(c,x,y));ctx.stroke();setInk(true);
  },[]);
  // Keep the entire page fixed for the duration of the signature, including
  // iOS Safari's edge bounce. Lock before opening, then restore the exact offset.
  useLayoutEffect(()=>{
    if(!signing||!editing||!canvas.current||!dialog.current)return;
    const pad=canvas.current,modal=dialog.current,button=launch.current;
    const html=document.documentElement,body=document.body;
    const x=window.scrollX,y=window.scrollY;
    const oldHtml=html.style.cssText,oldBody=body.style.cssText;
    const block=(e:Event)=>{if(e.cancelable)e.preventDefault();};
    let finger:number|null=null;
    const start=(e:TouchEvent)=>{
      block(e);
      if(finger!==null||active.current!==null||!e.changedTouches.length)return;
      const t=e.changedTouches[0];finger=t.identifier;
      startStroke(pad,t.clientX,t.clientY);
    };
    const move=(e:TouchEvent)=>{
      block(e);
      const t=Array.from(e.changedTouches).find(t=>t.identifier===finger);
      if(t)extendStroke(pad,t.clientX,t.clientY);
    };
    const end=(e:TouchEvent)=>{
      if(Array.from(e.changedTouches).some(t=>t.identifier===finger)){
        finger=null;setDrawing(false);
      }
    };
    const options={passive:false} as const;
    pad.addEventListener("touchstart",start,options);
    pad.addEventListener("touchmove",move,options);
    pad.addEventListener("touchend",end);
    pad.addEventListener("touchcancel",end);
    const blockOutside=(e:Event)=>{if(!(e.target instanceof Node)||!modal.contains(e.target))block(e);};
    document.addEventListener("touchmove",blockOutside,{capture:true,passive:false});
    document.addEventListener("wheel",blockOutside,{capture:true,passive:false});
    Object.assign(html.style,{overflow:"hidden",overscrollBehavior:"none",scrollBehavior:"auto"});
    Object.assign(body.style,{position:"fixed",top:`-${y}px`,left:`-${x}px`,width:"100%",overflow:"hidden",overscrollBehavior:"none"});
    modal.showModal();
    return ()=>{
      pad.removeEventListener("touchstart",start);
      pad.removeEventListener("touchmove",move);
      pad.removeEventListener("touchend",end);
      pad.removeEventListener("touchcancel",end);
      document.removeEventListener("touchmove",blockOutside,true);
      document.removeEventListener("wheel",blockOutside,true);
      active.current=null;
      modal.close();
      body.style.cssText=oldBody;
      window.scrollTo({left:x,top:y,behavior:"instant"});
      html.style.cssText=oldHtml;
      if(button?.isConnected)button.focus({preventScroll:true});
    };
  },[signing,editing,startStroke,extendStroke]);
  function pointerStart(e:PointerEvent<HTMLCanvasElement>){
    if(e.pointerType==="touch"||!e.isPrimary||e.button!==0||active.current!==null)return;
    e.preventDefault();
    const c=e.currentTarget;
    active.current=e.pointerId;c.setPointerCapture(e.pointerId);
    startStroke(c,e.clientX,e.clientY);
  }
  function pointerMove(e:PointerEvent<HTMLCanvasElement>){
    if(e.pointerId!==active.current)return;
    e.preventDefault();extendStroke(e.currentTarget,e.clientX,e.clientY);
  }
  function finish(e:PointerEvent<HTMLCanvasElement>){if(e.pointerId===active.current){active.current=null;setDrawing(false);}}
  function closePad(knownPng?:string){
    const png=knownPng??(ink&&!drawing?signature():null);
    let writes:Promise<void>|undefined;
    if(png)signedFor.current=identity;
    if(png&&localKey){
      touched.current=true;originalSignature.current=png;
      const serial=++writeSerial.current;
      const baseline=signedOrdered??seenOrdered;
      setLocal("saving");if(stop)setSignedOrdered(baseline);
      writes=saveOfflineDraft(localKey,{
        png,delivered:stop?Number(delivered):30,free:stop?Number(free):0,ordered:stop?baseline:30,
      }).then(()=>{if(writeSerial.current===serial)setLocal("saved");})
        .catch(()=>{if(writeSerial.current===serial)setLocal("error");});
    }
    setDrawing(false);setSigning(false);
    return writes;
  }
  function clear(){
    const c=canvas.current;c?.getContext("2d")?.clearRect(0,0,c.width,c.height);
    active.current=null;touched.current=true;originalSignature.current=null;signedFor.current=null;
    setSignedOrdered(null);setDrawing(false);setInk(false);setPreview("");setApproval(false);setError("");setLocal(null);
    if(localKey){
      const serial=++writeSerial.current;
      void removeOfflineDraft(localKey).catch(()=>{if(writeSerial.current===serial)setLocal("error");});
    }
  }
  function signature(){
    if(originalSignature.current)return originalSignature.current;
    const c=canvas.current;if(!c||!ink||drawing)return null;
    const src=c.getContext("2d",{willReadFrequently:true});if(!src)return null;
    const pixels=src.getImageData(0,0,c.width,c.height).data;
    let left=c.width,right=0,top=c.height,bottom=0;
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
      if(pixels[(y*c.width+x)*4+3]>16){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    }
    if(right<left||bottom<top)return null;
    const edge=4,w=right-left+1,h=bottom-top+1;
    const tight=document.createElement("canvas");tight.width=w+2*edge;tight.height=h+2*edge;
    tight.getContext("2d")?.drawImage(c,left,top,w,h,edge,edge,w,h);
    return tight.toDataURL("image/png");
  }
  const validQty=/^\d+$/.test(delivered)&&Number(delivered)>=1&&Number(delivered)<=100000
    &&/^\d+$/.test(free)&&Number(free)<=Number(delivered);
  const quoteKey=!rehearsal&&stop&&editing&&validQty&&online&&!checkFirst?
    JSON.stringify([stop.date,stop.venue,Number(delivered),Number(free),stop.ordered,stop.plannedFree??0,stop.latePrice??null,quoteRetry]):"";
  const quote=liveQuote?.key===quoteKey?liveQuote:null;
  const quoteError=draftFailure?.key===quoteKey?draftFailure.message:null;
  useLayoutEffect(()=>{
    reviewKey.current=quoteKey;
    return ()=>{reviewKey.current="";};
  },[quoteKey]);
  useEffect(()=>{
    if(!quoteKey||!stop||!navigator.onLine)return;
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),9000);
    let stale=false;
    const timer=window.setTimeout(async()=>{
      try{
        const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal:controller.signal,
          body:JSON.stringify({action:"draft",stop:{date:stop.date,venue:stop.venue},delivered:Number(delivered),free:Number(free),...(stop.latePrice!==undefined?{latePrice:stop.latePrice}:{})})});
        const p=await r.json();
        if(stale)return;
        if(!r.ok||!isState(p.state))throw Error(p.error||"Návrh správy sa nepodarilo pripraviť.");
        setUnreachable(false);
        applyState(p.state);
        if(p.state==="ready"){
          if(!isLiveDraft(p.draft)||typeof p.proof!=="string"||!p.proof)throw Error("Návrh správy nie je úplný. Skús ho obnoviť.");
          if(typeof p.ordered==="number")setSeenOrdered(p.ordered);
          setLiveQuote({key:quoteKey,draft:p.draft,proof:p.proof});
        }
      }catch(e){
        if(!stale)setDraftFailure({key:quoteKey,message:e instanceof Error&&e.name!=="AbortError"?e.message:
          "Spojenie sa nepodarilo overiť. Skús načítať návrh správy znova."});
      }finally{window.clearTimeout(timeout);}
    },180);
    return ()=>{stale=true;controller.abort();window.clearTimeout(timeout);window.clearTimeout(timer);};
    // The key changes whenever the request inputs or retry state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[quoteKey]);
  function adjust(qty:string,gratisValue:string){
    setDelivered(qty);setFree(gratisValue);setLiveQuote(null);setQuoteRetry(v=>v+1);clear();
  }
  const quoteReady=!!quote&&status==="ready"&&online&&!checkFirst;
  async function sendLive(fromPad=false){
    if(rehearsal||!stop||pending.current||initial==="sent"||confirmedStop.current===identity)return;
    if(!navigator.onLine){
      setError("Spojenie vypadlo. Podpis môžeš uložiť v telefóne. Pred ďalším odoslaním over stav po pripojení.");
      return;
    }
    if(!quote||!quoteReady||!ink||drawing||!validQty||
      (fromPad?!signing:signing||signedFor.current!==identity))return;
    let signed:string|null;
    try{signed=signature();}
    catch{signed=null;}
    if(!signed){setError("Podpis sa nepodarilo spracovať. Skús ho vymazať a podpísať sa znova.");return;}
    pending.current=true;setBusy(true);setError("");
    let known=false;
    try{
      if(fromPad)void closePad(signed);
      if(reviewKey.current!==quote.key||!navigator.onLine){
        setLiveQuote(null);setQuoteRetry(v=>v+1);
        setError("Podmienky sa zmenili pred odoslaním. Správu skontroluj a potvrď znova.");
        return;
      }
      // Stop offering a send immediately. A disconnect or timed-out response
      // does not prove that the server failed to submit the already approved mail.
      setCheckFirst(true);
      onSendStarted?.();
      const {r,p}=await withDeadline(24000,async signal=>{
        const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal,body:JSON.stringify({
          action:"confirm-send",stop:{date:stop.date,venue:stop.venue},delivered:Number(delivered),free:Number(free),
          signature:signed,approval:true,proof:quote.proof,...(stop.latePrice!==undefined?{latePrice:stop.latePrice}:{}),
        })});
        return {r,p:await r.json()};
      });
      known=r.status>=400&&r.status<500;
      if(!r.ok||!isState(p.state)||p.state==="ready")throw Error(p.error||"Odoslanie sa nepodarilo overiť.");
      setUnreachable(false);applyState(p.state);setCheckFirst(false);
    }catch(e){
      if(confirmedStop.current===identity)return;
      setLiveQuote(null);
      // An unknown outcome leaves the check-first latch in place. If a
      // parallel read already reported a server state, do not overwrite it.
      if(known){
        onSendRejected?.();
        setCheckFirst(false);
        setQuoteRetry(v=>v+1);
        setError(e instanceof Error?e.message:"Dodací list sa nepodarilo odoslať.");
      }
    }finally{pending.current=false;setBusy(false);}
  }
  async function submitDemo(action:"preview"|"send"){
    if(rehearsal||stop||!online||!navigator.onLine||checkFirst||pending.current||!ink||drawing||
      (action==="send"&&(!approval||!preview||status!=="ready")))return;
    const signed=signature();if(!signed)return;
    pending.current=true;setBusy(true);setError("");
    if(action==="preview"){setPreview("");setApproval(false);}
    let reachedServer=false;
    try{
      const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action,signature:signed,...(action==="send"?{approval:true}:{})
      })});
      reachedServer=true;setUnreachable(false);
      if(!r.ok){const p=await r.json();throw Error(p.error||"Dodací list sa nepodarilo spracovať.");}
      if(action==="preview"){
        setPreview(URL.createObjectURL(await r.blob()));void checkStatus();
      }else{
        const p=await r.json();applyState(p.state);
      }
    }catch(e){
      if(!reachedServer)setUnreachable(true);
      if(action==="send"){
        setPreview("");setApproval(false);
        if(!reachedServer)setCheckFirst(true);
        if(navigator.onLine)await checkStatus();
      }
      setError(!reachedServer
        ?action==="send"?"Spojenie vypadlo. Po pripojení najprv skontroluj stav odoslania.":"Spojenie vypadlo. Po pripojení skús pripraviť PDF znova."
        :e instanceof Error?e.message:"Dodací list sa teraz nepodarilo spracovať.");
    }finally{pending.current=false;setBusy(false);}
  }
  const changed=!!stop&&signedOrdered!==null&&(signedOrdered!==seenOrdered||signedOrdered!==stop.ordered);
  const numberStep=(which:"delivered"|"free",delta:number)=>{
    const value=Number(which==="delivered"?delivered:free);
    if(!Number.isSafeInteger(value))return;
    if(which==="delivered")adjust(String(Math.max(1,Math.min(100000,value+delta))),free);
    else adjust(delivered,String(Math.max(0,Math.min(Number(delivered)||0,value+delta))));
  };
  return <div className="mt-3 space-y-3">
    {stop&&editing&&stop.late&&<div className="dv-qty-summary"><div><span>Potvrdené odovzdanie</span><strong>{delivered} ks</strong></div><div><span>Grátis</span><strong>{free} ks</strong></div></div>}
    {stop&&editing&&!stop.late&&<div className="dv-quantity-fields">
      <section className="dv-quantity-card">
        <div className="dv-quantity-heading"><label htmlFor={label+"-delivered"}>Dodané avokáda Hass</label><span>{stop.ordered} ks objednaných</span></div>
        <div className="dv-stepper"><button type="button" aria-label="Znížiť dodané kusy" disabled={busy||!/^\d+$/.test(delivered)||Number(delivered)<=1} onClick={()=>numberStep("delivered",-1)}>−</button>
          <div className="dv-qty-input"><input id={label+"-delivered"} value={delivered} inputMode="numeric" disabled={busy} onChange={e=>adjust(e.target.value,free)}/><small>ks</small></div>
          <button type="button" aria-label="Zvýšiť dodané kusy" disabled={busy||!/^\d+$/.test(delivered)||Number(delivered)>=100000} onClick={()=>numberStep("delivered",1)}>+</button></div>
        <div className="dv-cartons"><button type="button" disabled={busy||!/^\d+$/.test(delivered)||Number(delivered)<=18} onClick={()=>numberStep("delivered",-18)}>− 1 kartón</button><span><Icon name="box" size={14}/>18 ks / kartón</span><button type="button" disabled={busy||!/^\d+$/.test(delivered)||Number(delivered)>99982} onClick={()=>numberStep("delivered",18)}>+ 1 kartón</button></div>
      </section>
      {allowFree&&<section className="dv-quantity-card"><div className="dv-quantity-heading"><label htmlFor={label+"-free"}>Grátis / odpis</label><span className="dv-amber">Povolená prevádzka</span></div>
        <div className="dv-stepper"><button type="button" disabled={busy||!/^\d+$/.test(free)||Number(free)<=0} aria-label="Znížiť grátis kusy" onClick={()=>numberStep("free",-1)}>−</button><div className="dv-qty-input"><input id={label+"-free"} value={free} inputMode="numeric" disabled={busy} onChange={e=>adjust(delivered,e.target.value)}/><small>ks</small></div><button type="button" aria-label="Zvýšiť grátis kusy" disabled={busy||!/^\d+$/.test(free)||!/^\d+$/.test(delivered)||Number(free)>=Number(delivered)} onClick={()=>numberStep("free",1)}>+</button></div>
        {orderGratisDefault(stop).review&&<p className="w-full text-amber-900">Odpis z objednávky: {stop.orderWriteoff} ks{(stop.plannedFree??0)>0?" · grátis z doobjednávky: "+stop.plannedFree+" ks":""}. Skontroluj a zadaj, koľko kusov je spolu grátis.</p>}
      </section>}
      {validQty?<div className="dv-qty-summary"><div><span>Spolu dodané</span><strong>{delivered} ks</strong></div><div><span>Fakturovateľné</span><strong>{Number(delivered)-Number(free)} ks</strong></div></div>:<p className="dv-warning" role="status">Skontroluj počet kusov a grátis. Grátis nesmie presiahnuť dodaný počet.</p>}
    </div>}
    {stop&&editing&&onHandover&&!signing&&!checkFirst&&<HandoverPanel date={stop.date} venue={stop.venue} current={stop.handover} delivered={Number(delivered)} free={Number(free)} valid={validQty} online={online} disabled={busy||drawing} rehearsal={rehearsal} onSaved={event=>{setQuoteRetry(v=>v+1);onHandover(event);}}/>}
    {editing&&<button ref={launch} type="button" disabled={busy||(!!stop&&!validQty)} className={"dv-sign-launch "+primary} onClick={()=>void openSignature()}><Icon name="doc" size={20}/>{ink?"Upraviť podpis":"Pokračovať k podpisu"}<Icon name="arrow" size={18}/></button>}
    <dialog ref={dialog} onCancel={e=>{e.preventDefault();void closePad();}} aria-labelledby={label}
      className="dv-sign-dialog fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-lg select-none overflow-y-auto overscroll-none rounded-2xl border border-[#d7e4dc] bg-[#f3f8f3] p-3 text-[#172b25] backdrop:bg-[#11261f]/65">
      <div className="space-y-2">
        <div className="dv-sign-heading"><div><span>Dodací list</span><h3 id={label}>{stop?"Potvrdenie prevzatia":"Skúšobný podpis"}</h3>{stop&&<p>{stop.venue}</p>}</div><button type="button" className={secondary} disabled={busy} onClick={()=>void closePad()}>Späť</button></div>
        {stop&&validQty&&<div className="dv-sign-summary"><span>Dodané avokáda</span><strong>{delivered} ks</strong><small>Grátis: {free} ks · Fakturovateľné: {Number(delivered)-Number(free)} ks</small></div>}
        {stop?.late&&quote?.draft.historical&&<p className="dv-warning">Dodanie: {quote.draft.historical.deliveryDate} · Podpis dnes: {quote.draft.historical.signatureDate}</p>}
        {stop&&quoteReady&&quote&&<div className="space-y-1 rounded-lg bg-white p-2 text-xs">
          <p className="break-all"><strong>Komu:</strong> {quote.draft.to}</p>
          <p>Dodací list <strong>{quote.draft.body?.number}</strong> · {quote.draft.body?.count} ks · <strong>{quote.draft.body?.total}</strong></p>{quote.draft.historical&&<p>Dodacia adresa: {quote.draft.historical.address} · {quote.draft.historical.priceWithVat.toFixed(2)} €/ks s DPH</p>}
        </div>}
        <div className="dv-sign-pad-title"><span>Podpis zákazníka</span><button type="button" onClick={clear} disabled={busy}>Vymazať</button></div>
        <canvas ref={canvas} aria-labelledby={label} width="900" height="300"
          className={`dv-sign-pad block ${stop&&quoteReady?"h-[clamp(86px,21dvh,155px)]":"h-[clamp(100px,31dvh,190px)]"} w-full touch-none select-none overscroll-none rounded-lg border border-dashed border-[#adc3b6] bg-white`}
          style={{touchAction:"none",WebkitTouchCallout:"none",WebkitUserSelect:"none"}}
          onPointerDown={pointerStart} onPointerMove={pointerMove}
          onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}/>
        <div className="dv-sign-actions">
          <button type="button" className={"dv-sign-launch "+primary} disabled={!ink||drawing||busy}
            onClick={()=>{if(rehearsal){if(validQty&&signature()){setSigning(false);onRehearsalConfirmed?.({paid:Number(delivered)-Number(free),free:Number(free),documents:1});applyState("sent");}}else if(stop&&quoteReady)void sendLive(true);else void closePad();}}>
            <Icon name="check" size={20}/>{rehearsal?"Potvrdiť skúšobnú dodávku":stop?(quoteReady?"Potvrdiť a odoslať DL":"Uložiť podpis"):"Použiť podpis"}
          </button>
        </div>
        {rehearsal&&<p className="text-xs text-[#415b4d]">Skúška · bez e-mailu a bez zápisu do evidencie dodaných kusov.</p>}
        {signing&&error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
    </dialog>
    {editing&&!rehearsal&&(!online||unreachable)&&<p role="status" className="text-sm text-[#4b6155]">{!online?"Bez signálu. Podpis môžeš uložiť, na PDF a e-mail potrebuješ internet.":"Internetové spojenie sa nepodarilo overiť. Podpis môžeš uložiť v telefóne."}</p>}
    {editing&&local==="saving"&&<p role="status" className="text-sm">Ukladám podpis v tomto telefóne…</p>}
    {editing&&local==="saved"&&<p role="status" className="text-sm font-bold text-[#153b2c]">Podpis je uložený v tomto telefóne.</p>}
    {editing&&local==="error"&&<p role="alert" className="text-sm text-red-700">{ink?"Podpis sa v telefóne nepodarilo uložiť. Nezatváraj Rozvoz, kým nepríde signál.":"Uložený podpis sa v telefóne nepodarilo odstrániť."}</p>}
    {editing&&checkFirst&&<div className="space-y-2 text-sm">
      <p role="status">{busy?"Overujem odoslanie dodacieho listu…":
        "Odoslanie zatiaľ nie je potvrdené. Pred ďalším odoslaním over stav."}</p>
      <button type="button" className={secondary} disabled={!online||checking} onClick={()=>void verifyStatus()}>{checking?"Overujem stav…":"Overiť stav odoslania"}</button>
    </div>}
    {ink&&editing&&changed&&<p role="status" className="rounded-lg bg-[#f3f8dc] p-2 text-sm">Počet v rozvoze sa zmenil. Pred odoslaním skontroluj, že podpis patrí k skutočne dodaným {delivered} ks. Zmena dodaných kusov vyžaduje nový podpis.</p>}
    {stop&&editing&&online&&quoteError&&<div className="space-y-2 text-sm">
      <p role="alert">{quoteError}</p>
      <button type="button" className={secondary} disabled={busy} onClick={()=>setQuoteRetry(v=>v+1)}>Obnoviť návrh</button>
    </div>}
    {stop&&editing&&quoteKey&&!quote&&!quoteError&&<p role="status" className="text-sm">Načítavam návrh správy…</p>}
    {stop&&editing&&quote&&<section aria-label="Odoslanie dodacieho listu" className="space-y-2 rounded-lg border border-[#d7e4dc] bg-white p-3 text-sm">
      <p className="break-all"><strong>Komu:</strong> {quote.draft.to}</p>
      <p>Dodací list <strong>{quote.draft.body?.number}</strong> · {quote.draft.body?.count} ks · <strong>{quote.draft.body?.total}</strong></p>{quote.draft.historical&&<p>Dodacia adresa: {quote.draft.historical.address} · {quote.draft.historical.priceWithVat.toFixed(2)} €/ks s DPH</p>}
      {ink&&!signing&&<button type="button" className={primary}
        disabled={!quoteReady||busy||drawing||signedFor.current!==identity}
        onClick={()=>void sendLive()}>Potvrdiť a odoslať</button>}
    </section>}
    {!rehearsal&&!stop&&ink&&editing&&<>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!online||checkFirst||!ink||drawing||busy} className={secondary} onClick={()=>void submitDemo("preview")}>Pripraviť zelené PDF</button>
        {preview&&<a href={preview} download={draft?.filename??"dodaci-list.pdf"} className={secondary}>Otvoriť PDF</a>}
      </div>
      {draft&&status==="ready"&&<section aria-label="Návrh e-mailu" className="space-y-2 rounded-lg border border-[#d7e4dc] bg-white p-3 text-sm">
        <p><strong>Od:</strong> {draft.from}</p>
        <p><strong>Komu:</strong> {draft.to} (bez kópie)</p>
        <p><strong>Predmet:</strong> {draft.subject}</p>
        {draft.body?<div className="space-y-3">
          <p>Dobrý deň,</p>
          <p>v prílohe posielame dodací list <strong>{draft.body.number}</strong>.</p>
          <p>Odberateľ: {draft.body.customer}</p>
          <p>Počet kusov: {draft.body.count}</p>
          <p>Suma spolu: {draft.body.total}</p>
        </div>:<p className="whitespace-pre-line">{draft.text}</p>}
        <p><strong>Príloha:</strong> {draft.filename}</p>
        <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={approval} disabled={!online||!preview||busy} onChange={e=>setApproval(e.target.checked)} /> {stop?"Potvrdzujem odoslanie podpísaného dodacieho listu.":"Potvrdzujem odoslanie skúšobného e-mailu."}</label>
        <button type="button" className={primary} disabled={!online||!approval||!preview||busy} onClick={()=>void submitDemo("send")}>{stop?"Odoslať dodací list":"Odoslať skúšobný e-mail"}</button>
      </section>}
    </>}
    {!signing&&error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {status==="sent"&&<>
      <p role="status" className="text-sm font-bold text-[#153b2c]">{rehearsal?"Skúšobná dodávka potvrdená · bez odoslania a evidencie":stop?"Vybavené · dodací list odoslaný":"Skúšobný e-mail bol odoslaný."}</p>
      {stop&&!rehearsal&&<a href={endpoint+"&document=1"} target="_blank" rel="noopener" className={secondary}>Otvoriť odoslaný dodací list</a>}
    </>}
    {(status==="sending"||status==="review")&&<div className="space-y-2 text-sm">
      <p role="status">{status==="sending"?"E-mail sa odosiela.":"Stav e-mailu treba overiť. Ďalší sa neodošle."}</p>
      <button type="button" className={secondary} disabled={!online||checking} onClick={()=>void verifyStatus()}>{checking?"Overujem stav…":"Overiť stav"}</button>
    </div>}
  </div>;
}
