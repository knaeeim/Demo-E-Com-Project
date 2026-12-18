"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useState } from "react";
import { QtyInput } from "@/components/qty-input";
import { Segmented } from "@/components/segmented";
import { StockPicker } from "@/components/stock-picker";
import { Alert, Button, Card, Empty, Field, Table, Textarea, VariantTag } from "@/components/ui";
import { api, type StockRow, useApi } from "@/lib/client";
import { dateOnly, dateTime, taka } from "@/lib/format";
import { METHOD_LABEL, type Method, type Return, returnBy, returnedQty, type Sale } from "@/lib/types";

type NewLine = StockRow & { qty: number };

export function ReturnForm({ receiptNo }: { receiptNo: string }) {
  const { data, error, reload } = useApi<{ sale: Sale }>(`/api/sales/${encodeURIComponent(receiptNo)}`);
  const [done, setDone] = useState<Return | null>(null);
  const [now] = useState(() => Date.now()); // read once when the receipt is opened

  if (error) return <Empty>{error}</Empty>;
  if (!data) return null;
  if (done) return <Done r={done} onAnother={() => (setDone(null), reload())} />;

  const sale = data.sale;
  const deadline = returnBy(sale);
  const header = (
    <p className="mb-4 text-sm text-ink-2">
      Receipt {sale.receiptNo} · {sale.location.name} · {dateTime(sale.createdAt)} · {taka(sale.total)} {METHOD_LABEL[sale.paymentMethod]}
    </p>
  );
  if (now > deadline.getTime())
    return (
      <>
        {header}
        <Alert tone="amber">The 7-day window for this receipt ended on {dateOnly(deadline)}</Alert>
      </>
    );
  if (sale.items.every((i) => i.quantity <= returnedQty(i)))
    return (
      <>
        {header}
        <Alert tone="amber">Everything on this receipt has already been returned</Alert>
      </>
    );
  return (
    <>
      {header}
      <Form sale={sale} deadline={deadline} onDone={setDone} />
    </>
  );
}

function Form({ sale, deadline, onDone }: { sale: Sale; deadline: Date; onDone: (r: Return) => void }) {
  const [back, setBack] = useState<Record<string, number>>({});
  const [exchange, setExchange] = useState(false);
  const [lines, setLines] = useState<NewLine[]>([]);
  const [method, setMethod] = useState<Method>("CASH");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const value = sale.items.reduce((n, i) => n + (back[i.variantId] ?? 0) * Number(i.unitPrice), 0);
  const newTotal = exchange ? lines.reduce((n, l) => n + l.qty * Number(l.price), 0) : 0;
  const pay = Math.max(0, newTotal - value);
  const refund = Math.max(0, value - newTotal);
  const reserved = Object.fromEntries(lines.map((l) => [l.variantId, l.qty]));
  // Same rule as the server: money back only up to what was paid on this receipt (not exchange credit).
  const maxRefund = Number(sale.refundable ?? Infinity);
  const overRefund = refund > maxRefund;

  function add(r: StockRow) {
    setLines((ls) => (ls.some((l) => l.variantId === r.variantId) ? ls.map((l) => (l.variantId === r.variantId ? { ...l, qty: Math.min(l.quantity, l.qty + 1) } : l)) : [...ls, { ...r, qty: 1 }]));
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ return: Return }>("/api/returns", {
        saleId: sale.id,
        items: Object.entries(back)
          .filter(([, q]) => q > 0)
          .map(([variantId, quantity]) => ({ variantId, quantity })),
        exchangeItems: exchange && lines.length ? lines.map((l) => ({ variantId: l.variantId, quantity: l.qty })) : undefined,
        paymentMethod: pay > 0 ? method : undefined,
        reason: reason.trim() || undefined,
      });
      onDone(r.return);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <Card title="Coming back" actions={<span className="text-sm text-ink-3">Returnable until {dateOnly(deadline)}</span>} flush>
          <Table>
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Paid</th>
                <th className="num">Can return</th>
                <th className="num">Returning</th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((i) => {
                const left = i.quantity - returnedQty(i);
                return (
                  <tr key={i.id} className={left ? undefined : "opacity-50"}>
                    <td>
                      <span className="block">{i.variant.product.name}</span>
                      <VariantTag color={i.variant.color} size={i.variant.size} sku={i.variant.sku} />
                    </td>
                    <td className="num">{taka(i.unitPrice)}</td>
                    <td className="num text-ink-3">{left}</td>
                    <td className="num">{left ? <QtyInput min={0} max={left} value={back[i.variantId] ?? 0} onChange={(n) => setBack((b) => ({ ...b, [i.variantId]: n }))} /> : <span className="text-ink-3">Returned</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>

        <Card
          title="Taking instead"
          actions={
            <Segmented
              label="Return or exchange"
              value={exchange ? "x" : "r"}
              onChange={(v) => setExchange(v === "x")}
              options={[
                { value: "r", label: "Refund" },
                { value: "x", label: "Exchange" },
              ]}
            />
          }
        >
          {!exchange ? (
            <p className="text-sm text-ink-2">Refund only. Switch to Exchange when the customer takes other items, such as a different size</p>
          ) : (
            <div className="space-y-4">
              {lines.length > 0 && (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {lines.map((l) => (
                    <li key={l.variantId} className="flex items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{l.product}</p>
                        <VariantTag color={l.color} size={l.size} />
                      </div>
                      <QtyInput value={l.qty} max={l.quantity} onChange={(n) => setLines((ls) => ls.map((x) => (x.variantId === l.variantId ? { ...x, qty: n } : x)))} />
                      <span className="w-20 text-right text-sm tnum">{taka(l.qty * Number(l.price))}</span>
                      <button aria-label={`Remove ${l.sku}`} onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))} className="grid size-8 place-items-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-ink">
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <StockPicker locationId={sale.locationId} onPick={add} needStock reserved={reserved} />
            </div>
          )}
        </Card>
      </div>

      <Card title="Settle">
        <dl className="space-y-2 text-sm tnum">
          <div className="flex justify-between">
            <dt className="text-ink-2">Returned value</dt>
            <dd>{taka(value)}</dd>
          </div>
          {exchange && (
            <div className="flex justify-between">
              <dt className="text-ink-2">New items</dt>
              <dd>{taka(newTotal)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between border-t border-line pt-3">
            <dt>{pay > 0 ? "Customer pays" : `Refund · ${METHOD_LABEL[sale.paymentMethod]}`}</dt>
            <dd className="text-2xl font-medium">{taka(pay > 0 ? pay : refund)}</dd>
          </div>
        </dl>
        {overRefund ? (
          <p className="mt-2 text-xs text-bad">At most {taka(maxRefund)} can be refunded on this receipt (the rest was exchange credit); exchange for other items instead</p>
        ) : (
          refund > 0 && sale.paymentMethod !== "CASH" && <p className="mt-2 text-xs text-ink-3">Refunds go back the way the sale was paid</p>
        )}
        {pay > 0 && (
          <div className="mt-4">
            <Segmented label="Payment method" value={method} onChange={setMethod} options={(["CASH", "CARD", "MOBILE"] as const).map((m) => ({ value: m, label: METHOD_LABEL[m] }))} />
          </div>
        )}
        <Field label="Reason" className="mt-4">
          <Textarea rows={2} maxLength={500} placeholder="e.g. too small" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="mt-4 space-y-3">
          <Alert>{error}</Alert>
          <Button className="w-full" disabled={busy || value === 0 || (exchange && !lines.length) || overRefund} onClick={submit}>
            {busy ? "Saving" : exchange ? "Complete exchange" : "Complete return"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function Done({ r, onAnother }: { r: Return; onAnother: () => void }) {
  const refund = Number(r.refundAmount);
  const ex = r.exchangeSale;
  const pay = ex ? Number(ex.total) - Number(ex.creditApplied) : 0;
  return (
    <Card className="max-w-lg">
      <p className="text-lg font-medium">Return {r.returnNo} saved</p>
      <p className="mt-1 text-sm text-ink-2">Returned items are back in {r.location.name} stock</p>
      <dl className="mt-4 space-y-2 text-sm tnum">
        <div className="flex justify-between">
          <dt className="text-ink-2">Returned value</dt>
          <dd>{taka(r.value)}</dd>
        </div>
        {refund > 0 && (
          <div className="flex justify-between">
            <dt className="text-ink-2">Give back · {METHOD_LABEL[r.refundMethod]}</dt>
            <dd className="font-medium">{taka(refund)}</dd>
          </div>
        )}
        {pay > 0 && (
          <div className="flex justify-between">
            <dt className="text-ink-2">Collect · {METHOD_LABEL[ex!.paymentMethod]}</dt>
            <dd className="font-medium">{taka(pay)}</dd>
          </div>
        )}
      </dl>
      <div className="mt-6 flex gap-2">
        {ex && (
          <Link href={`/sales/${ex.receiptNo}`} className="inline-flex h-9 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700">
            New receipt {ex.receiptNo}
          </Link>
        )}
        <Button variant="secondary" onClick={onAnother}>
          Back to receipt
        </Button>
      </div>
    </Card>
  );
}
