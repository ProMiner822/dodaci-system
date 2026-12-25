import {readBilling,validBillingRange,BillingError} from "./driver-owner-billing";
import {ownerDailySummary} from "./driver-owner-summary";

export async function ownerAuditSnapshot(date:string){
  if(!validBillingRange(date,date))throw new BillingError("Vyber platný deň z posledných 90 dní.",400);
  const [billing,daily]=await Promise.all([readBilling(date,date,true),ownerDailySummary(date)]);
  // Minimal owner-only reconciliation data. No addresses, signatures, recipient
  // mailboxes, or accounting identifiers. Explicitly as-of, not an invoice.
  return {version:1,date,asOf:Date.now(),unresolved:billing.unresolved,historyBounded:billing.historyBounded,
    docs:billing.docs.map(({number,date,venue,paid,free,grossCents,disposition})=>({number,date,venue,paid,free,grossCents,disposition})),
    unsigned:daily.rows.flatMap(r=>r.handover?[{venue:r.venue,delivered:r.handover.delivered,free:r.handover.free,at:r.handover.at}]:[]),
    open:daily.open,followUp:daily.followUp};
}
