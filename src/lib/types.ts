// Shapes of API responses as the browser sees them (Decimal money arrives as a string).
export type Method = "CASH" | "CARD" | "MOBILE";
export const METHOD_LABEL: Record<Method, string> = { CASH: "Cash", CARD: "Card", MOBILE: "bKash / Nagad" };

export type VariantInfo = { id: string; sku: string; size: string; color: string; price: string; product: { name: string } };

export type SaleItem = { id: string; variantId: string; quantity: number; unitPrice: string; variant: VariantInfo; returnItems?: { quantity: number }[] };

export type Sale = {
  id: string;
  receiptNo: number;
  createdAt: string;
  paymentMethod: Method;
  total: string;
  creditApplied: string;
  location: { name: string };
  user: { name: string };
  items: SaleItem[];
};

export const returnedQty = (i: SaleItem) => (i.returnItems ?? []).reduce((n, r) => n + r.quantity, 0);
