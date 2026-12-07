import { z } from "zod";
import { calculateDeliveryPrices } from "./calculations";
import type { PDFData } from "./pdf";

export const DRIVER_PILOT = Object.freeze({
  company: "EDOKIN Cubicon",
  address: "Staré Grunty 24, Bratislava",
  recipient: "cubicon@example.test",
  ordered: 25,
  priceWithVat: 1.9,
  date: "2026-12-08",
});

export function driverPilotEnabled() {
  // May be exercised locally or on a Vercel Preview only; never on Production.
  return process.env.VERCEL_ENV === "preview" ||
    (!process.env.VERCEL_ENV && process.env.NODE_ENV === "development");
}

const body = z.object({
  quantity: z.number().int().min(1).max(2000),
  signature: z.string().max(372000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/),
}).strict();

export function buildDriverPilot(input: unknown): PDFData {
  const { quantity, signature } = body.parse(input);
  const bytes = Buffer.from(signature.slice("data:image/png;base64,".length), "base64");
  if (bytes.length < 33 || bytes.length > 278000 ||
      bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      bytes.subarray(12, 16).toString("ascii") !== "IHDR") throw Error("Neplatný podpis.");
  const w = bytes.readUInt32BE(16);
  const h = bytes.readUInt32BE(20);
  if (!w || !h || w > 3072 || h > 3072 || w * h > 4000000) throw Error("Neplatný rozmer podpisu.");
  return {
    deliveryNumber: "TEST-CUBICON",
    date: DRIVER_PILOT.date,
    customerName: DRIVER_PILOT.company,
    customerEmail: DRIVER_PILOT.recipient,
    address: DRIVER_PILOT.address,
    ico: "",
    icdph: "",
    quantity,
    freeQuantity: 0,
    priceWithVat: DRIVER_PILOT.priceWithVat,
    signatureData: signature,
    preview: true,
    ...calculateDeliveryPrices(quantity, DRIVER_PILOT.priceWithVat),
  };
}
