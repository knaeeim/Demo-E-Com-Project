"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { useLocations } from "@/components/location-picker";
import { QtyInput } from "@/components/qty-input";
import { StockPicker } from "@/components/stock-picker";
import { Alert, Button, Card, Empty, PageTitle, Table, VariantTag } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { api, type StockRow } from "@/lib/client";

type Line = StockRow & { add: number };

export default function ReceivePage() {
  const user = useUser();
  const warehouse = useLocations().find((l) => l.type === "WAREHOUSE");
  const locationId = user.location?.type === "WAREHOUSE" ? user.locationId! : (warehouse?.id ?? "");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const [pickerKey, setPickerKey] = useState(0);

  if (user.role === "MANAGER" && user.location?.type !== "WAREHOUSE") return <Empty>Only the warehouse receives goods from suppliers</Empty>;

  const setQty = (variantId: string, add: number) => setLines((ls) => ls.map((l) => (l.variantId === variantId ? { ...l, add: Math.max(1, add) } : l)));

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ received: number }>("/api/stock/receive", { locationId, items: lines.map((l) => ({ variantId: l.variantId, quantity: l.add })) });
      setMsg({ tone: "green", text: `${r.received} units added to the warehouse` });
      setLines([]);
      setPickerKey((k) => k + 1); // refresh the quantities shown in the picker
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle sub="New goods from suppliers come in at the warehouse; outlets get stock through transfers">Receive from supplier</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card title="Find items">
          <StockPicker
            key={pickerKey}
            locationId={locationId}
            onPick={(r) => setLines((ls) => (ls.some((l) => l.variantId === r.variantId) ? ls.map((l) => (l.variantId === r.variantId ? { ...l, add: l.add + 1 } : l)) : [...ls, { ...r, add: 1 }]))}
          />
        </Card>
        <Card title="Delivery" flush>
          {lines.length === 0 ? (
            <Empty>Pick items on the left to add them to this delivery</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">In warehouse</th>
                  <th className="num">Receiving</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.variantId}>
                    <td>
                      <span className="block">{l.product}</span>
                      <VariantTag color={l.color} size={l.size} sku={l.sku} />
                    </td>
                    <td className="num text-ink-3">{l.quantity}</td>
                    <td className="num">
                      <QtyInput value={l.add} onChange={(n) => setQty(l.variantId, n)} />
                    </td>
                    <td className="w-10">
                      <button aria-label={`Remove ${l.sku}`} onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))} className="grid size-8 place-items-center rounded-md text-ink-3 hover:bg-raised hover:text-ink">
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <div className="space-y-3 border-t border-line p-4">
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            <div className="flex items-center justify-between">
              <span className="text-sm text-ink-2 tnum">{lines.reduce((n, l) => n + l.add, 0)} units</span>
              <Button disabled={!lines.length || busy || !locationId} onClick={submit}>
                {busy ? "Saving" : "Add to warehouse stock"}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
