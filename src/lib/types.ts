// Shapes of API responses as the browser sees them (Decimal money arrives as a string).
import { returnDeadline } from "./return-policy";

export type Method = "CASH" | "CARD" | "MOBILE";
export const METHOD_LABEL: Record<Method, string> = { CASH: "Cash", CARD: "Card", MOBILE: "bKash / Nagad" };

export type VariantInfo = { id: string; sku: string; size: string; color: string; price: string; product: { name: string } };

export type SaleItem = { id: string; variantId: string; quantity: number; unitPrice: string; variant: VariantInfo; returnItems?: { quantity: number }[] };

export type Sale = {
  id: string;
  receiptNo: number;
  locationId: string;
  createdAt: string;
  paymentMethod: Method;
  total: string;
  creditApplied: string;
  location: { name: string };
  user: { name: string };
  items: SaleItem[];
  returnBy?: string; // from GET /api/sales/:id: an exchange receipt keeps the original purchase's deadline
  refundable?: string; // money that can still be refunded on this receipt
};

/** Last moment this receipt's goods can come back. */
export const returnBy = (s: Pick<Sale, "createdAt" | "returnBy">) => (s.returnBy ? new Date(s.returnBy) : returnDeadline(new Date(s.createdAt)));

export const returnedQty = (i: SaleItem) => (i.returnItems ?? []).reduce((n, r) => n + r.quantity, 0);

export type TransferStatus = "IN_TRANSIT" | "RECEIVED" | "RECEIVED_WITH_SHORTAGE";
export type Transfer = {
  id: string;
  transferNo: number;
  fromLocationId: string;
  toLocationId: string;
  status: TransferStatus;
  note: string | null;
  receiveNote: string | null;
  sentAt: string;
  receivedAt: string | null;
  from: { name: string };
  to: { name: string };
  sentBy: { name: string };
  receivedBy: { name: string } | null;
  items: { id: string; variantId: string; quantitySent: number; quantityReceived: number | null; variant: VariantInfo }[];
  totals: { sent: number; received: number | null; missing: number | null };
};

export type Return = {
  id: string;
  returnNo: number;
  createdAt: string;
  value: string;
  refundAmount: string;
  refundMethod: Method;
  reason: string | null;
  location: { name: string };
  user: { name: string };
  sale: { receiptNo: number };
  exchangeSale: { receiptNo: number; total: string; creditApplied: string; paymentMethod: Method } | null;
  items: { id: string; quantity: number; saleItem: { unitPrice: string; variant: VariantInfo } }[];
};

export type Money = { in: string; out: string; net: string };
export type DaySummary = { date: string; salesCount: number; returnsCount: number; grossSales: string; returnsValue: string; netSales: string; byMethod: Record<Method, Money> };
export type Closing = {
  id: string;
  businessDate: string;
  openingFloat: string;
  cashSales: string;
  cashRefunds: string;
  expectedCash: string;
  countedCash: string;
  difference: string;
  note: string | null;
  closedAt: string;
  location?: { name: string };
  closedBy: { name: string };
};
