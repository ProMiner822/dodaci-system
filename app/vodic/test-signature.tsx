"use client";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import type {PointerEvent} from "react";
type Draft={to:string;from:string;subject:string;text:string;filename:string};
type State="ready"|"sending"|"sent"|"review";
const path="/api/vodic-doklad";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-semibold disabled:opacity-50";
export function CubiconTestSignature({onSent}:{onSent:()=>void}){
  const [signing,setSigning]=useState(false),[ink,setInk]=useState(false),[drawing,setDrawing]=useState(false);
  const [draft,setDraft]=useState<Draft|null>(null),[status,setStatus]=useState<State|null>(null);
  const [preview,setPreview]=useState(""),[approval,setApproval]=useState(false);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),active=useRef<number|null>(null);
  const dialog=useRef<HTMLDialogElement>(null),launch=useRef<HTMLButtonElement>(null);
  const pending=useRef(false);
  async function checkStatus(){
    try{
      const r=await fetch(path,{cache:"no-store"});
      const p=await r.json();if(!r.ok)throw Error(p.error);
      setStatus(p.state);setDraft(p.draft);if(p.state==="sent")onSent();
    }catch{setError("Stav testu sa nepodarilo načítať.");}
  }
  useEffect(()=>{
    // This GET never generates a document or sends email.
    void checkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{
    if(!preview)return;
    return ()=>URL.revokeObjectURL(preview);
  },[preview]);
  // Keep the entire page fixed for the duration of the signature, including
  // iOS Safari's edge bounce. Lock before opening, then restore the exact offset.
  useLayoutEffect(()=>{
    if(!signing||!canvas.current||!dialog.current)return;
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
    document.addEventListener("touchmove",block,{capture:true,passive:false});
    document.addEventListener("wheel",block,{capture:true,passive:false});
    Object.assign(html.style,{overflow:"hidden",overscrollBehavior:"none",scrollBehavior:"auto"});
    Object.assign(body.style,{position:"fixed",top:`-${y}px`,left:`-${x}px`,width:"100%",overflow:"hidden",overscrollBehavior:"none"});
    modal.showModal();
    return ()=>{
      pad.removeEventListener("touchstart",start);
      pad.removeEventListener("touchmove",move);
      pad.removeEventListener("touchend",end);
      pad.removeEventListener("touchcancel",end);
      document.removeEventListener("touchmove",block,true);
      document.removeEventListener("wheel",block,true);
      active.current=null;
      modal.close();
      body.style.cssText=oldBody;
      window.scrollTo({left:x,top:y,behavior:"instant"});
      html.style.cssText=oldHtml;
      if(button?.isConnected)button.focus({preventScroll:true});
    };
  },[signing]);
  function point(c:HTMLCanvasElement,x:number,y:number){
    const r=c.getBoundingClientRect();
    return [(x-r.left)*c.width/r.width,(y-r.top)*c.height/r.height] as const;
  }
  function startStroke(c:HTMLCanvasElement,x:number,y:number){
    const ctx=c.getContext("2d");if(!ctx)return;
    setPreview("");setApproval(false);setDrawing(true);
    ctx.strokeStyle="#153b2c";ctx.lineWidth=5;ctx.lineCap="round";ctx.lineJoin="round";
    ctx.beginPath();ctx.moveTo(...point(c,x,y));
  }
  function extendStroke(c:HTMLCanvasElement,x:number,y:number){
    const ctx=c.getContext("2d");if(!ctx)return;
    ctx.lineTo(...point(c,x,y));ctx.stroke();setInk(true);
  }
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
  function closePad(){
    setDrawing(false);setSigning(false);
  }
  function clear(){
    const c=canvas.current;c?.getContext("2d")?.clearRect(0,0,c.width,c.height);
    active.current=null;setDrawing(false);setInk(false);setPreview("");setApproval(false);setError("");
  }
  function signature(){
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
  async function submit(action:"preview"|"send"){
    if(pending.current||!ink||drawing||(action==="send"&&(!approval||!preview||status!=="ready")))return;
    const signed=signature();if(!signed)return;
    pending.current=true;setBusy(true);setError("");
    try{
      const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,signature:signed,...(action==="send"?{approval:true}:{})})});
      if(!r.ok){const p=await r.json();throw Error(p.error||"Test sa nepodaril.");}
      if(action==="preview")setPreview(URL.createObjectURL(await r.blob()));
      else{
        const p=await r.json();setStatus(p.state);
        if(p.state==="sent")onSent();
      }
    }catch(e){setError(e instanceof Error?e.message:"Test sa teraz nepodaril.");if(action==="send")await checkStatus();}
    finally{pending.current=false;setBusy(false);}
  }
  return <div className="mt-3 space-y-3">
    <button ref={launch} type="button" disabled={busy} className={primary} onClick={()=>setSigning(true)}>{ink?"Upraviť podpis":"Podpísať dodací list"}</button>
    <dialog ref={dialog} onCancel={e=>{e.preventDefault();closePad();}} aria-labelledby="cubicon-pilot-sign"
      className="fixed inset-0 m-auto max-h-none w-[calc(100%-1.5rem)] max-w-lg touch-none select-none overflow-hidden overscroll-none rounded-2xl border border-[#d7e4dc] bg-[#f3f8f3] p-3 text-[#172b25] backdrop:bg-[#11261f]/65">
      <div className="space-y-2">
        <h3 id="cubicon-pilot-sign" className="font-semibold">Skúšobný podpis</h3>
        <canvas ref={canvas} aria-labelledby="cubicon-pilot-sign" width="900" height="300"
          className="block h-[clamp(72px,31dvh,180px)] w-full touch-none select-none overscroll-none rounded-lg border border-dashed border-[#adc3b6] bg-white"
          style={{touchAction:"none",WebkitTouchCallout:"none",WebkitUserSelect:"none"}}
          onPointerDown={pointerStart} onPointerMove={pointerMove}
          onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}/>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={!ink||drawing} onClick={closePad}>Použiť podpis</button>
          <button type="button" className={secondary} onClick={clear}>Vymazať podpis</button>
          <button type="button" className={secondary} onClick={closePad}>Zavrieť</button>
        </div>
      </div>
    </dialog>
    {ink&&<>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!ink||drawing||busy} className={secondary} onClick={()=>void submit("preview")}>Pripraviť zelené PDF</button>
        {preview&&<a href={preview} download="Tropic-Cubicon-TEST-30.pdf" className={secondary}>Otvoriť PDF</a>}
      </div>
      {draft&&status==="ready"&&<section aria-label="Návrh testovacieho e-mailu" className="space-y-2 rounded-lg border border-[#d7e4dc] bg-white p-3 text-sm">
        <p><strong>Komu:</strong> {draft.to} (bez kópie)</p>
        <p><strong>Predmet:</strong> {draft.subject}</p>
        <p>{draft.text}</p>
        <p><strong>Príloha:</strong> {draft.filename}</p>
        <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={approval} disabled={!preview||busy} onChange={e=>setApproval(e.target.checked)} /> Potvrdzujem odoslanie skúšobného e-mailu.</label>
        <button type="button" className={primary} disabled={!approval||!preview||busy} onClick={()=>void submit("send")}>Odoslať skúšobný e-mail</button>
      </section>}
    </>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {status==="sent"&&<p role="status" className="text-sm font-bold text-[#153b2c]">Skúšobný e-mail bol odoslaný.</p>}
    {(status==="sending"||status==="review")&&<div className="space-y-2 text-sm">
      <p role="status">{status==="sending"?"E-mail sa odosiela.":"Stav e-mailu treba overiť. Ďalší sa neodošle."}</p>
      <button type="button" className={secondary} onClick={()=>void checkStatus()}>Overiť stav</button>
    </div>}
  </div>;
}
