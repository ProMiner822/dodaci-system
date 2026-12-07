export interface Company {
  id: string;
  name: string;
  email: string;
  priceWithVat: number;
  ico: string;
  icdph: string;
  dic: string;
  address: string;
  // Extra recipients copied on every delivery email (comma/semicolon list).
  ccEmails?: string;
  // Light price history: the prior price and when it changed.
  previousPrice?: number;
  priceChangedAt?: string;
}

export interface Supplier {
  name: string;
  address1: string;
  address2: string;
  country: string;
  ico: string;
  icdph: string;
  dic: string;
  email: string;
  phone: string;
}

export interface DeliveryPayload {
  deliveryNumber: string;
  date: string;
  customerName: string;
  customerEmail: string;
  address: string;
  ico: string;
  icdph: string;
  quantity: number;
  freeQuantity: number;
  priceWithVat: number;
  totalWithoutVat: number;
  vatAmount: number;
  totalWithVat: number;
  signatureData: string;
  pdfVersion?: "tropic-green-v1";
  ccEmails?: string;
}

// Lightweight summary stored in history.json (no signature) so the list loads
// fast. The full payload for re-send/download lives in its own blob.
export interface HistoryEntry {
  deliveryNumber: string;
  date: string;
  company: string;
  quantity: number;
  freeQuantity: number;
  totalWithVat: number;
  sentAt: string;
  status: "sent" | "failed";
  messageId?: string;
  error?: string;
}

export interface DeliveryCalculations {
  priceWithoutVat: number;
  vatPerPiece: number;
  totalWithVat: number;
  totalWithoutVat: number;
  vatAmount: number;
}
