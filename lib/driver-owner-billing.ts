import {randomUUID} from "node:crypto";
import {BlobPreconditionFailedError} from "@vercel/blob";
import {z} from "zod";
import {driverToday} from "./driver-route";
import {normalizeVenue} from "./driver-route-records";
import {readOwnerLedgerRaw} from "./driver-owner-ledger";
import {docStates,disposition,dispositionSchema,invoiceNumber,putDocMonth,readDocMonth,reasonSchema,stateKey} from "./driver-owner-doc-state";

const date=z.string().regex(/^20\d\d-\d\d-\d\d$/);
const valid=(s:string)=>date.safeParse(s).success&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const shift=(s:string,n:number)=>new Date(Date.parse(s+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
export function validBillingRange(from:string,to:string,today=driverToday()){
  return valid(from)&&valid(to)&&valid(today)&&from<=to&&to<=today&&from>=shift(today,-89);
}
const base={date,id:z.string().regex(/^[a-f0-9]{64}$/),revision:z.uuid().nullable()};
export const billingChange=z.object({...base,invoice:invoiceNumber.nullable()}).strict();
export const correctionChange=z.object({...base,disposition:dispositionSchema,reason:reasonSchema,confirmed:z.literal(true)}).strict();
type Change=z.infer<typeof billingChange>;
type Correction=z.infer<typeof correctionChange>;
export class BillingError extends Error {
  constructor(message:string,public status:number){super(message);}
}
export async function readBilling(from:string,to:string,all=false){
  if(!validBillingRange(from,to))throw new BillingError("Vyber obdobie v rámci posledných 90 dní.",400);
  return readBillingDocs(from,to,all,all);
}
// All financial readers share the same state snapshot; excluded docs are only
// visible when the owner explicitly opens the full correction history.
export async function readBillingDocs(from:string,to:string,includeNoCharge=false,includeExcluded=false){
  const ledger=await readOwnerLedgerRaw(from,to);
  const state=await docStates(ledger.docs);
  const all=ledger.docs.map(doc=>{
    const row=state(doc);
    return {...doc,invoice:row?.invoice??null,revision:row?.revision??null,disposition:disposition(row),
      audit:row?.audit??[],correctionBlocked:ledger.unresolved.some(i=>i.date===doc.date&&(!i.venue||normalizeVenue(i.venue)===normalizeVenue(doc.venue)))};
  });
  const active=all.filter(d=>d.disposition==="active");
  const docs=(includeExcluded?all:active).filter(d=>includeNoCharge||d.grossCents>0)
    .sort((a,b)=>a.venue.localeCompare(b.venue,"sk")||b.date.localeCompare(a.date)||a.number.localeCompare(b.number,"sk"));
  return {from,to,docs,noCharge:active.filter(d=>d.grossCents===0).length,
    excluded:all.length-active.length,unresolved:ledger.unresolved.length,historyBounded:ledger.historyBounded};
}
export async function changeBilling(raw:Change){
  const parsed=billingChange.safeParse(raw);
  if(!parsed.success)throw new BillingError("Skontroluj číslo faktúry a doklad.",400);
  const {date,id,invoice,revision}=parsed.data;
  if(!validBillingRange(date,date))throw new BillingError("Doklad musí byť z posledných 90 dní.",400);
  const {docs}=await readOwnerLedgerRaw(date,date);
  const doc=docs.find(d=>d.id===id&&d.date===date&&d.grossCents>0);
  if(!doc||docs.filter(d=>d.id===id&&d.date===date).length!==1)
    throw new BillingError("Potvrdený doklad sa nenašiel. Obnov zoznam.",404);
  const month=date.slice(0,7),idHash=stateKey(id,date);
  const conflict="Priradenie sa medzitým zmenilo. Obnov zoznam a skús znova.";
  for(let tries=0;tries<4;tries++){
    const current=await readDocMonth(month),old=current.rows[idHash];
    if(disposition(old)!=="active")throw new BillingError("Vylúčený doklad nemožno priradiť k faktúre.",409);
    if((old?.invoice??null)===invoice)return {invoice,revision:old?.revision??null};
    if((old?.revision??null)!==revision)throw new BillingError(conflict,409);
    const updated={...old,invoice,revision:randomUUID(),changedAt:Date.now()};
    try{
      await putDocMonth(month,{...current.rows,[idHash]:updated},current.etag);
      return {invoice,revision:updated.revision};
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw new BillingError(conflict,409);
}
export async function changeCorrection(raw:Correction){
  const parsed=correctionChange.safeParse(raw);
  if(!parsed.success)throw new BillingError("Skontroluj doklad, dôvod a potvrdenie.",400);
  const {id,date,revision,disposition:next,reason}=parsed.data;
  if(!validBillingRange(date,date))throw new BillingError("Doklad musí byť z posledných 90 dní.",400);
  const ledger=await readOwnerLedgerRaw(date,date);
  const matching=ledger.docs.filter(d=>d.id===id&&d.date===date);
  if(matching.length!==1)throw new BillingError("Jednoznačný potvrdený doklad sa nenašiel.",404);
  if(ledger.unresolved.some(i=>i.date===date&&(!i.venue||normalizeVenue(i.venue)===normalizeVenue(matching[0].venue))))
    throw new BillingError("Dodávka má nejasné záznamy. Najprv ich over.",409);
  const month=date.slice(0,7),hash=stateKey(id,date);
  const conflict="Stav dokladu sa zmenil. Obnov zoznam a skús znova.";
  for(let tries=0;tries<4;tries++){
    const current=await readDocMonth(month),old=current.rows[hash];
    if(old?.invoice)throw new BillingError("Doklad má priradenú faktúru. Najprv over fakturáciu; oprava nič nemení na vystavenej faktúre.",409);
    if((old?.revision??null)!==revision)throw new BillingError(conflict,409);
    if(disposition(old)===next)return {disposition:next,revision:old?.revision??null,audit:old?.audit??[]};
    if((old?.audit?.length??0)>=50)throw new BillingError("História opráv dosiahla limit. Doklad sa nezmenil.",409);
    const changedAt=Date.now();
    const updated={invoice:null,revision:randomUUID(),changedAt,
      audit:[...(old?.audit??[]),{disposition:next,reason,changedAt}]};
    try{
      await putDocMonth(month,{...current.rows,[hash]:updated},current.etag);
      return {disposition:next,revision:updated.revision,audit:updated.audit};
    }catch(e){if(!(e instanceof BlobPreconditionFailedError))throw e;}
  }
  throw new BillingError(conflict,409);
}
