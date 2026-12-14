import { VAT_RATE } from "./constants";
export const OWNER_PURCHASE_CENTS=103;
type Doc={paid:number;free:number;grossCents:number};
export function ownerDocFinance(doc:Doc,rate=VAT_RATE){
  if(![doc.paid,doc.free,doc.grossCents].every(v=>Number.isSafeInteger(v)&&v>=0)||
    (!doc.paid&&doc.grossCents)||!Number.isFinite(rate)||rate<0||rate>1) return null;
  const netCents=Math.round(doc.grossCents/(1+rate));
  const purchaseCents=(doc.paid+doc.free)*OWNER_PURCHASE_CENTS;
  return {netCents,vatCents:doc.grossCents-netCents,purchaseCents,marginCents:netCents-purchaseCents};
}
