"use client";
import { useState } from "react";
import SignatureCanvas from "../_components/SignatureCanvas";

export default function DriverPilotForm(props:{venue:string;address:string;ordered:number;recipient:string}) {
  const [signature, setSignature] = useState("");
  const [count, setCount] = useState(String(props.ordered));
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !signature) return;
    setBusy(true);setMessage("Pripravujem skúšobný PDF…");
    try {
      const res = await fetch("/api/driver-pilot", { method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({quantity: Number(count),signature}) });
      if (!res.ok) {
        const response = await res.json().catch(() => null);
        throw Error(response?.error ?? "PDF sa teraz nepodarilo vytvoriť.");
      }
      if (!res.headers.get("content-type")?.includes("application/pdf")) throw Error("Najprv sa prihlás do dodacieho systému.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");a.href=url;a.download="Tropic-Cubicon-TEST.pdf";
      document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),120000);
      setMessage("Skúšobné PDF je pripravené. Nič sa neodoslalo ani nezapísalo do archívu.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "PDF sa nepodarilo vytvoriť.");
    } finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-xl p-5 sm:p-8">
    <p className="mb-3 text-sm font-bold uppercase text-muted">Tropic · Test · Neplatný doklad</p>
    <h1 className="text-3xl font-bold">{props.venue}</h1>
    <p className="mb-4 text-muted">{props.address}</p>
    <p className="mb-4 rounded border border-border p-3">Použi skúšobný podpis. PDF si môžeš stiahnuť, ale e-mail sa neodošle a doklad sa nezapíše do histórie.</p>
    <form onSubmit={submit} className="grid gap-4">
      <label className="grid gap-2 font-semibold">Skutočne dodané (ks)
        <input className="max-w-40 rounded border border-border p-2 text-base" type="number" inputMode="numeric"
          min="1" max="2000" step="1" required value={count} onChange={(e)=>setCount(e.target.value)} />
      </label>
      <p className="text-muted">Objednané: {props.ordered} ks. Počet uprav len pri rozdiele.</p>
      <div className="rounded border border-border">
        <SignatureCanvas signatureData={signature} onSignatureChange={setSignature} signContext={props.venue+" · "+count+" ks · TEST"} />
      </div>
      <div className="rounded border border-border p-3">
        <p><strong>Náhľad príjemcu:</strong> {props.recipient}</p>
        <p><strong>Predmet:</strong> TEST – Tropic dodací list pre {props.venue}</p>
      </div>
      <button type="submit" disabled={!signature || busy} className="min-h-12 rounded bg-accent px-4 font-bold text-accent-ink disabled:opacity-50">Stiahnuť skúšobné PDF</button>
      <p role="status">{message}</p>
    </form>
  </main>;
}
