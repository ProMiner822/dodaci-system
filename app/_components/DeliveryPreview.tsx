"use client";

import { useState, useEffect, useRef } from "react";
import type { Company, Supplier, DeliveryCalculations } from "@/lib/types";
import { formatEUR, formatDateSK } from "@/lib/formatting";
import DocumentModal from "./DocumentModal";

interface DeliveryPreviewProps {
  supplier: Supplier;
  selectedCompany: Company | undefined;
  customerName: string;
  deliveryNumber: string;
  date: string;
  quantity: number;
  freeQuantity: number;
  calculations: DeliveryCalculations;
  priceWithVat: number;
  signatureData: string;
}

export default function DeliveryPreview({
  supplier,
  selectedCompany,
  customerName,
  deliveryNumber,
  date,
  quantity,
  freeQuantity,
  calculations,
  priceWithVat,
  signatureData,
}: DeliveryPreviewProps) {
  const [showPreview, setShowPreview] = useState(true);
  const [docOpen, setDocOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      const width = entries[0].contentRect.width;
      // 595 is the A4 document width, subtract padding
      const newScale = Math.min(1, (width - 16) / 595);
      setScale(newScale);
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {/* Mobile: Toggle button + collapsible scaled preview */}
      <div className="lg:hidden" ref={containerRef}>
        <div className="mb-3 flex gap-2">
          <button
            type="button"
            onClick={() => setShowPreview(!showPreview)}
            className="flex min-h-[48px] flex-1 items-center justify-between rounded-lg border border-border bg-surface px-4 text-sm font-bold text-muted transition-colors hover:text-foreground"
            aria-expanded={showPreview}
          >
            <span>Náhľad dokumentu</span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`transition-transform duration-200 ${showPreview ? "rotate-180" : ""}`}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setDocOpen(true)}
            aria-label="Zväčšiť dokument"
            className="flex min-h-[48px] w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted transition-colors hover:border-border-strong hover:text-foreground active:scale-95"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          </button>
        </div>

        {showPreview && (
          <button
            type="button"
            onClick={() => setDocOpen(true)}
            aria-label="Otvoriť dokument na celú obrazovku"
            className="mb-4 block w-full cursor-zoom-in overflow-hidden rounded-lg border border-border bg-surface-alt"
          >
            <div
              style={{ height: 842 * scale + 16 }}
              className="overflow-hidden p-2"
            >
              <div
                style={{
                  width: 595,
                  minHeight: 842,
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                }}
                className="bg-white p-6 text-black"
              >
                <PreviewContent
                  supplier={supplier}
                  selectedCompany={selectedCompany}
                  customerName={customerName}
                  deliveryNumber={deliveryNumber}
                  date={date}
                  quantity={quantity}
                  freeQuantity={freeQuantity}
                  calculations={calculations}
                  priceWithVat={priceWithVat}
                  signatureData={signatureData}
                />
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Desktop: Always visible */}
      <div className="hidden lg:block">
        <div className="rounded-lg border border-border bg-surface-alt p-4">
          <button
            type="button"
            onClick={() => setDocOpen(true)}
            className="block w-full cursor-zoom-in"
            aria-label="Otvoriť dokument na celú obrazovku"
          >
          <div
            className="min-h-[980px] bg-white p-6 text-black"
            role="document"
            aria-label="Náhľad dodacieho listu"
          >
            <PreviewContent
              supplier={supplier}
              selectedCompany={selectedCompany}
              customerName={customerName}
              deliveryNumber={deliveryNumber}
              date={date}
              quantity={quantity}
              freeQuantity={freeQuantity}
              calculations={calculations}
              priceWithVat={priceWithVat}
              signatureData={signatureData}
            />
          </div>
          </button>
        </div>
      </div>

      <DocumentModal
        open={docOpen}
        onClose={() => setDocOpen(false)}
        supplier={supplier}
        selectedCompany={selectedCompany}
        customerName={customerName}
        deliveryNumber={deliveryNumber}
        date={date}
        quantity={quantity}
        freeQuantity={freeQuantity}
        calculations={calculations}
        priceWithVat={priceWithVat}
        signatureData={signatureData}
      />
    </>
  );
}

export function PreviewContent({
  supplier,
  selectedCompany,
  customerName,
  deliveryNumber,
  date,
  quantity,
  freeQuantity,
  calculations,
  priceWithVat,
  signatureData,
}: DeliveryPreviewProps) {
  const rows = [
    { title: "Avokádo Hass", count: quantity, price: priceWithVat, net: calculations.totalWithoutVat, tax: calculations.vatAmount, total: calculations.totalWithVat },
    ...(freeQuantity > 0 ? [{ title: "Avokádo Hass grátis", count: freeQuantity, price: 0, net: 0, tax: 0, total: 0 }] : []),
  ];
  return (
    <div className="text-[#172b25]">
      <header className="rounded-2xl bg-[#153b2c] px-5 py-5 text-white">
        <p className="text-xs font-bold tracking-widest text-[#ddf4a9]">TROPIC AVOKÁDA</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-5">
          <div>
            <h2 className="text-[34px] font-bold">Dodací list</h2>
            <p className="break-all text-sm text-[#d4e6d8]">Číslo dokladu: {deliveryNumber}</p>
          </div>
          <div className="text-sm"><p className="text-[#d4e6d8]">Dátum dodania</p><p className="font-bold">{formatDateSK(date)}</p></div>
        </div>
      </header>
      <div className="my-7 grid grid-cols-2 gap-6 break-words border-b border-[#dde7df] pb-5 text-sm text-[#4b6155]">
        <div>
          <p className="text-xs font-bold tracking-wide">DODÁVATEĽ</p>
          <p className="my-1 text-[16px] font-bold text-[#172b25]">{supplier.name}</p>
          <p>{supplier.address1}</p><p>{supplier.address2}</p><p>{supplier.country}</p>
          <p>IČO: {supplier.ico} · DIČ: {supplier.dic}</p><p>IČ DPH: {supplier.icdph}</p>
          <p>{supplier.email} · {supplier.phone}</p>
        </div>
        <div className="border-l border-[#dde7df] pl-5">
          <p className="text-xs font-bold tracking-wide">ODBERATEĽ</p>
          <p className="my-1 text-[16px] font-bold text-[#172b25]">{customerName}</p>
          {selectedCompany?.address && <p>{selectedCompany.address}</p>}
          {selectedCompany?.ico && <p>IČO: {selectedCompany.ico}</p>}
          {selectedCompany?.dic && <p>DIČ: {selectedCompany.dic}</p>}
          {selectedCompany?.icdph && <p>IČ DPH: {selectedCompany.icdph}</p>}
          {selectedCompany?.email && <p>{selectedCompany.email}</p>}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[16px] font-bold">Položky dodávky</h3>
        <p className="text-sm font-bold">Dodané spolu: {quantity + freeQuantity} ks</p>
      </div>
      <table className="w-full border-collapse text-[13px]">
        <caption className="sr-only">Položky dodacieho listu</caption>
        <thead className="bg-[#edf5ed]"><tr>
          {["Položka", "Počet", "Cena/ks", "Bez DPH", "DPH", "Spolu"].map((h,i) => <th key={h} scope="col" className={i?"p-2 text-right":"p-2 text-left"}>{h}</th>)}
        </tr></thead>
        <tbody>
          {rows.map(r => <tr key={r.title} className="border-b border-[#dde7df]">
            <th scope="row" className="py-3 pl-2 text-left">{r.title}</th>
            <td className="p-2 text-right">{r.count} ks</td>
            {[r.price,r.net,r.tax,r.total].map((v,i) => <td key={i} className={"p-2 text-right "+(i===3?"font-bold":"")}>{formatEUR(v)}</td>)}
          </tr>)}
        </tbody>
      </table>
      <div className="mt-6 grid grid-cols-2 gap-6 text-sm">
        <div className="rounded-lg bg-[#edf5ed] p-3">
          <p className="text-xs font-bold tracking-wide">ROZPIS KUSOV</p>
          <p className="mt-2 font-bold">{quantity} ks platených</p>
          {freeQuantity>0 && <p>{freeQuantity} ks grátis</p>}
        </div>
        <div>
          <p className="flex justify-between gap-2"><span>Suma bez DPH</span><span>{formatEUR(calculations.totalWithoutVat)}</span></p>
          <p className="flex justify-between gap-2"><span>DPH</span><span>{formatEUR(calculations.vatAmount)}</span></p>
          <p className="mt-2 flex flex-wrap justify-between gap-2 rounded-lg bg-[#153b2c] p-3 font-bold text-white"><span>Suma spolu</span><span className="text-lg text-[#ddf4a9]">{formatEUR(calculations.totalWithVat)}</span></p>
        </div>
      </div>
      <div className="mt-9 border-t border-[#dde7df] pt-4 text-sm">
        <p className="mb-2 text-xs font-bold tracking-wide text-[#4b6155]">POTVRDENIE PREVZATIA</p>
        <div className="grid min-h-14 grid-cols-[1.4fr_1fr] items-center gap-6 font-bold">
          <div className="flex items-center gap-3">
            <span>Prevzal:</span>
            {signatureData ? <img src={signatureData} alt={`Podpis zákazníka - ${customerName}`} className="h-12 w-36 object-contain object-left" /> : <span className="flex-1 border-b border-[#dde7df]" />}
          </div>
          <div className="flex items-center gap-3"><span>Dňa:</span><span className="flex-1 border-b border-[#dde7df]" /></div>
        </div>
      </div>
    </div>
  );
}
