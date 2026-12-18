"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { LocationPicker } from "@/components/location-picker";
import { QtyInput } from "@/components/qty-input";
import { Receipt } from "@/components/receipt";
import { Segmented } from "@/components/segmented";
import { StockPicker } from "@/components/stock-picker";
import { Alert, Button, Card, Empty, PageTitle, VariantTag } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { api, newRequestId, type Page, type StockRow } from "@/lib/client";
import { taka } from "@/lib/format";
import { METHOD_LABEL, type Method, type Sale } from "@/lib/types";

type Line = StockRow & { qty: number };

export default function PosPage() {
  const user = useUser();
  const [ownerOutlet, setOwnerOutlet] = useState("");
  const locationId = user.role === "OWNER" ? ownerOutlet : user.locationId!;
  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<Method>("CASH");
  const [requestId, setRequestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sale, setSale] = useState<Sale | null>(null);
  const [pickerKey, setPickerKey] = useState(0);

  if (user.location?.type === "WAREHOUSE") return <Empty>The warehouse doesn&apos;t sell; use Transfers to send stock to outlets</Empty>;

  const total = lines.reduce((n, l) => n + Number(l.price) * l.qty, 0);
  const reserved = Object.fromEntries(lines.map((l) => [l.variantId, l.qty]));

  function add(r: StockRow) {
    setError("");
    setLines((ls) => {
      const found = ls.find((l) => l.variantId === r.variantId);
      if (!found) return [...ls, { ...r, qty: 1 }];
      return ls.map((l) => (l.variantId === r.variantId ? { ...l, qty: Math.min(l.quantity, l.qty + 1) } : l));
    });
  }

  // The cart was picked from the old outlet's stock: start again at the new one.
  function changeOutlet(id: string) {
    setOwnerOutlet(id);
    setLines([]);
    setSale(null);
    setError("");
  }

  async function refreshCart() {
    const fresh = await Promise.all(
      lines.map((l) => api<Page<{ rows: StockRow[] }>>(`/api/stock?locationId=${locationId}&q=${encodeURIComponent(l.sku)}`).then((r) => r.rows.find((x) => x.variantId === l.variantId)?.quantity ?? 0)),
    );
    setLines((ls) => ls.map((l, i) => ({ ...l, quantity: fresh[i], qty: Math.min(l.qty, fresh[i]) })).filter((l) => l.qty > 0));
  }

  async function charge() {
    setBusy(true);
    setError("");
    try {
      // The same requestId is resent if this click is retried, so the server never sells the cart twice.
      const r = await api<{ sale: Sale }>("/api/sales", { locationId, paymentMethod: method, requestId, items: lines.map((l) => ({ variantId: l.variantId, quantity: l.qty })) });
      setSale(r.sale);
      setLines([]);
      setMethod("CASH"); // most customers pay cash; don't carry the last customer's card choice over
      setRequestId(newRequestId());
    } catch (e) {
      // e.g. someone at the other counter just sold the last one: show why, then bring the cart in line with
      // what is really on the shelf now.
      setError((e as Error).message);
      await refreshCart();
    } finally {
      setBusy(false);
      setPickerKey((k) => k + 1); // show fresh quantities
    }
  }

  return (
    <>
      <PageTitle sub={user.role === "OWNER" ? "Sell at an outlet" : user.location?.name} actions={<LocationPicker outletsOnly value={ownerOutlet} onChange={changeOutlet} />}>
        New sale
      </PageTitle>

      {!locationId ? (
        <Card>
          <Empty>Choose the outlet you are selling at</Empty>
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
          <Card title="Products">
            <StockPicker key={`${locationId}-${pickerKey}`} locationId={locationId} onPick={add} needStock reserved={reserved} />
          </Card>

          {sale ? (
            <div className="space-y-4">
              <Receipt sale={sale} />
              <div className="flex justify-center gap-2">
                <Button variant="secondary" onClick={() => window.print()}>
                  Print
                </Button>
                <Button onClick={() => setSale(null)}>Next customer</Button>
              </div>
            </div>
          ) : (
            <Card title="Cart" flush>
              {lines.length === 0 ? (
                <Empty>Pick products to add them</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {lines.map((l) => (
                    <li key={l.variantId} className="flex items-center gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{l.product}</p>
                        <div className="mt-1">
                          <VariantTag color={l.color} size={l.size} />
                        </div>
                      </div>
                      <QtyInput value={l.qty} max={l.quantity} onChange={(n) => setLines((ls) => ls.map((x) => (x.variantId === l.variantId ? { ...x, qty: n } : x)))} />
                      <span className="w-20 text-right text-sm tnum">{taka(Number(l.price) * l.qty)}</span>
                      <button aria-label={`Remove ${l.sku}`} onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))} className="grid size-8 place-items-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-ink">
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="space-y-4 border-t border-line p-5">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-ink-2">Total</span>
                  <span className="text-[28px] leading-none font-medium tnum">{taka(total)}</span>
                </div>
                <Segmented label="Payment method" value={method} onChange={setMethod} options={(["CASH", "CARD", "MOBILE"] as const).map((m) => ({ value: m, label: METHOD_LABEL[m] }))} />
                <Alert>{error}</Alert>
                <Button className="h-11 w-full" disabled={!lines.length || busy} onClick={charge}>
                  {busy ? "Saving sale" : `Charge ${taka(total)}`}
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
