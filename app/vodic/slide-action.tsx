"use client";
import {useEffect,useRef,useState} from "react";
import type {PointerEvent} from "react";

type Props={label:string;onConfirm:()=>void|Promise<void>;disabled?:boolean;busy?:boolean};
type Gesture={id:number;x:number;y:number;span:number;target:HTMLDivElement;direction:"waiting"|"horizontal"};

const inset=6;
const threshold=.7;
function release(g:Gesture){
  try{if(g.target.hasPointerCapture(g.id))g.target.releasePointerCapture(g.id);}catch{/* Capture may have ended with the pointer. */}
}
const clamp=(value:number,max:number)=>Math.max(0,Math.min(value,max));

export function SlideAction({label,onConfirm,disabled=false,busy=false}:Props){
  const [offset,setOffset]=useState(0),[dragging,setDragging]=useState(false),[localBusy,setLocalBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const track=useRef<HTMLDivElement>(null),active=useRef<Gesture|null>(null),locked=useRef(false);
  const inactive=disabled||busy||localBusy;
  function reset(){
    const g=active.current;
    active.current=null;
    if(g)release(g);
    setDragging(false);setOffset(0);
  }
  useEffect(()=>{
    if(inactive&&active.current)reset();
  },[inactive]);
  useEffect(()=>()=>{const g=active.current;active.current=null;if(g)release(g);},[]);
  async function confirm(){
    if(inactive||locked.current)return;
    locked.current=true;setLocalBusy(true);setFailed(false);
    try{await onConfirm();}catch{setFailed(true);}
    finally{locked.current=false;setLocalBusy(false);}
  }
  function pointerDown(e:PointerEvent<HTMLDivElement>){
    if(inactive||locked.current||active.current||!e.isPrimary||e.button!==0||!track.current)return;
    const target=e.currentTarget,span=track.current.clientWidth-target.offsetWidth-inset*2;
    if(span<32)return;
    try{target.setPointerCapture(e.pointerId);}catch{return;}
    active.current={id:e.pointerId,x:e.clientX,y:e.clientY,span,target,direction:"waiting"};
    setFailed(false);setDragging(true);setOffset(0);
  }
  function displacement(e:PointerEvent<HTMLDivElement>,g:Gesture){
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(g.direction==="waiting"){
      if(Math.max(Math.abs(dx),Math.abs(dy))<8)return 0;
      if(dx<=0||Math.abs(dy)>dx*1.12)return null;
      g.direction="horizontal";
    }
    return clamp(dx,g.span);
  }
  function pointerMove(e:PointerEvent<HTMLDivElement>){
    const g=active.current;
    if(!g||g.id!==e.pointerId)return;
    if(inactive){reset();return;}
    const amount=displacement(e,g);
    if(amount===null)reset();
    else setOffset(amount);
  }
  function pointerUp(e:PointerEvent<HTMLDivElement>){
    const g=active.current;
    if(!g||g.id!==e.pointerId)return;
    const amount=displacement(e,g);
    reset();
    if(amount!==null&&amount>=g.span*threshold)void confirm();
  }
  function pointerCancelled(e:PointerEvent<HTMLDivElement>){
    if(active.current?.id===e.pointerId)reset();
  }
  return <div className="w-full min-w-0 max-w-lg space-y-1">
    <div ref={track} aria-hidden="true"
      className={`relative flex min-h-14 select-none items-center overflow-hidden rounded-xl border border-[#44715b] bg-[#153b2c] px-[56px] py-2 text-center text-sm font-bold text-white ${inactive?"opacity-60":""}`}>
      <div className={`pointer-events-none absolute inset-y-0 left-0 bg-[#30694d] ${dragging?"":"transition-[width] motion-reduce:transition-none"}`}
        style={{width:offset>0?offset+50:0}} />
      <span className="pointer-events-none relative mx-auto">{busy||localBusy?"Potvrdzujem…":label}<span className="block text-xs font-medium text-[#d3ebac]">Potiahni doprava</span></span>
      <div
        className={`absolute left-[6px] top-1/2 grid h-11 w-11 -translate-y-1/2 touch-pan-y place-items-center rounded-lg bg-[#d9f59e] text-[#153b2c] ${inactive?"cursor-default":dragging?"cursor-grabbing":"cursor-grab transition-transform motion-reduce:transition-none"}`}
        style={{transform:`translate3d(${offset}px,-50%,0)`,touchAction:"pan-y"}}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
        onPointerCancel={pointerCancelled} onLostPointerCapture={pointerCancelled}>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h15m-6-6 6 6-6 6"/>
        </svg>
      </div>
    </div>
    <details className="rounded-lg px-1 text-xs text-[#315541]">
      <summary className="w-fit cursor-pointer py-1 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Potvrdiť bez potiahnutia</summary>
      <button type="button" className="mt-1 min-h-10 rounded-lg border border-[#adc3b6] bg-white px-3 py-2 text-sm font-bold disabled:opacity-50"
        disabled={inactive} onKeyDown={e=>{if(e.repeat&&(e.key==="Enter"||e.key===" "))e.preventDefault();}}
        onClick={()=>{reset();void confirm();}}>{label}</button>
    </details>
    {(busy||localBusy)&&<p role="status" className="sr-only">Potvrdzujem…</p>}
    {failed&&<p role="alert" className="text-sm text-red-700">Akciu sa nepodarilo potvrdiť. Skús to znova.</p>}
  </div>;
}
