"use client";
import {useEffect,useRef,useState} from "react";
import type {PointerEvent} from "react";
type Draft={to:string;from:string;subject:string;text:string;filename:string};
type State="ready"|"sending"|"sent"|"review";
const path="/api/vodic-doklad";
const primary="rounded-lg bg-[#153b2c] px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary="rounded-lg border border-[#adc3b6] px-3 py-2 text-sm font-semibold disabled:opacity-50";
export function CubiconTestSignature({onSent}:{onSent:()=>void}){
  const [shown,setShown]=useState(false),[ink,setInk]=useState(false),[drawing,setDrawing]=useState(false);
  const [draft,setDraft]=useState<Draft|null>(null),[status,setStatus]=useState<State|null>(null);
  const [preview,setPreview]=useState(""),[approval,setApproval]=useState(false);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),active=useRef<number|null>(null);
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
  useEffect(()=>{
    if(!shown||!canvas.current)return;
    const pad=canvas.current;
    const stop=(e:TouchEvent)=>{if(e.cancelable)e.preventDefault();};
    pad.addEventListener("touchstart",stop,{passive:false});
    pad.addEventListener("touchmove",stop,{passive:false});
    return ()=>{pad.removeEventListener("touchstart",stop);pad.removeEventListener("touchmove",stop);};
  },[shown]);
  useEffect(()=>{
    if(!drawing)return;
    const stop=(e:WheelEvent)=>{if(e.cancelable)e.preventDefault();};
    window.addEventListener("wheel",stop,{passive:false,capture:true});
    return ()=>window.removeEventListener("wheel",stop,true);
  },[drawing]);
  function point(e:PointerEvent<HTMLCanvasElement>){
    const c=e.currentTarget, r=c.getBoundingClientRect();
    return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height] as const;
  }
  function touchStart(e:PointerEvent<HTMLCanvasElement>){
    if(busy||!e.isPrimary||e.button!==0||active.current!==null)return;
    e.preventDefault();setPreview("");setApproval(false);
    const c=e.currentTarget,ctx=c.getContext("2d");if(!ctx)return;
    active.current=e.pointerId;setDrawing(true);c.setPointerCapture(e.pointerId);
    ctx.strokeStyle="#153b2c";ctx.lineWidth=5;ctx.lineCap="round";ctx.lineJoin="round";
    ctx.beginPath();ctx.moveTo(...point(e));
  }
  function touchMove(e:PointerEvent<HTMLCanvasElement>){
    if(e.pointerId!==active.current)return;
    const ctx=e.currentTarget.getContext("2d");if(!ctx)return;
    e.preventDefault();ctx.lineTo(...point(e));ctx.stroke();setInk(true);
  }
  function finish(e:PointerEvent<HTMLCanvasElement>){if(e.pointerId===active.current){active.current=null;setDrawing(false);}}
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
    {!shown?<button type="button" className={primary} onClick={()=>setShown(true)}>Podpísať dodací list</button>:<>
      <label id="cubicon-pilot-sign" className="block font-semibold">Skúšobný podpis</label>
      <canvas ref={canvas} aria-labelledby="cubicon-pilot-sign" width="900" height="300"
        className="h-[138px] w-full touch-none select-none overscroll-contain rounded-lg border border-dashed border-[#adc3b6] bg-white"
        style={{touchAction:"none",WebkitTouchCallout:"none"}}
        onPointerDown={touchStart} onPointerMove={touchMove}
        onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}/>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className={secondary} onClick={clear}>Vymazať podpis</button>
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
