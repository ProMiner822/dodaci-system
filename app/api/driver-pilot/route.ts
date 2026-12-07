import { NextResponse } from "next/server";
import { buildDriverPilot, driverPilotEnabled } from "@/lib/driver-pilot";
import { generateDeliveryPDF } from "@/lib/pdf";

export const runtime = "nodejs";
const MAX_BYTES = 380000;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function POST(req: Request) {
  if (!driverPilotEnabled()) return fail("Skúška je dostupná iba v testovacej verzii.", 404);
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
      (req.headers.has("origin") && req.headers.get("origin") !== new URL(req.url).origin)) {
    return fail("Použi originálny skúšobný formulár.", 400);
  }
  const reader = req.body?.getReader();
  if (!reader) return fail("Chýba podpis a počet kusov.", 400);
  try {
    let count = 0;
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > MAX_BYTES) {
        await reader.cancel();
        return fail("Podpis je príliš veľký.", 413);
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    const input = JSON.parse(chunks.join("") + decoder.decode());
    const payload = buildDriverPilot(input);
    const pdf = await generateDeliveryPDF(payload);
    return new Response(new Uint8Array(pdf), { headers: {
      ...headers, "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="Tropic-Cubicon-TEST.pdf"',
    }});
  } catch {
    return fail("Skontroluj počet kusov a zadaj skúšobný podpis.", 400);
  }
}
