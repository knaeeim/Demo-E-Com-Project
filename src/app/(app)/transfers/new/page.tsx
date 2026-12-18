"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLocations } from "@/components/location-picker";
import { QtyInput } from "@/components/qty-input";
import { StockPicker } from "@/components/stock-picker";
import { Alert, Button, Card, Empty, Field, PageTitle, Select, Table, Textarea, VariantTag } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { api, type StockRow } from "@/lib/client";
import type { Transfer } from "@/lib/types";

type Line = StockRow & { qty: number };

export default function NewTransferPage() {
  const user = useUser();
  const router = useRouter();
  const locations = useLocations();
  const [ownerFrom, setOwnerFrom] = useState("");
  // Default source for the owner is the warehouse; a manager always sends from their own location.
  const fromId = user.role === "OWNER" ? ownerFrom || (locations.find((l) => l.type === "WAREHOUSE")?.id ?? "") : user.locationId!;
  const [toId, setToId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const units = lines.reduce((n, l) => n + l.qty, 0);
  const reserved = Object.fromEntries(lines.map((l) => [l.variantId, l.qty]));

  function add(r: StockRow) {
    setLines((ls) => (ls.some((l) => l.variantId === r.variantId) ? ls.map((l) => (l.variantId === r.variantId ? { ...l, qty: Math.min(l.quantity, l.qty + 1) } : l)) : [...ls, { ...r, qty: 1 }]));
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ transfer: Transfer }>("/api/transfers", {
        fromLocationId: fromId,
        toLocationId: toId,
        note: note.trim() || undefined,
        items: lines.map((l) => ({ variantId: l.variantId, quantity: l.qty })),
      });
      router.push(`/transfers/${r.transfer.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle sub="Stock leaves the source now and is in transit until the destination counts it">Send stock</PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card title="Pick items">
          {user.role === "OWNER" && (
            <Field label="From" className="mb-4">
              <Select
                value={fromId}
                onChange={(e) => {
                  setOwnerFrom(e.target.value);
                  setLines([]); // items were picked from the old source's stock
                  if (e.target.value === toId) setToId(""); // can't send to itself
                }}
                className="w-full"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {fromId && <StockPicker key={fromId} locationId={fromId} onPick={add} needStock reserved={reserved} />}
        </Card>

        <Card title="Transfer" flush>
          <div className="border-b border-line p-5">
            <Field label="To">
              <Select value={toId} onChange={(e) => setToId(e.target.value)} className="w-full">
                <option value="" disabled>
                  Choose destination
                </option>
                {locations
                  .filter((l) => l.id !== fromId)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
          {lines.length === 0 ? (
            <Empty>Pick items on the left to add them</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Available</th>
                  <th className="num">Sending</th>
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
                      <QtyInput value={l.qty} max={l.quantity} onChange={(n) => setLines((ls) => ls.map((x) => (x.variantId === l.variantId ? { ...x, qty: n } : x)))} />
                    </td>
                    <td className="w-10">
                      <button aria-label={`Remove ${l.sku}`} onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))} className="grid size-8 place-items-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-ink">
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <div className="space-y-4 border-t border-line p-5">
            <Field label="Note" hint="Optional, e.g. courier or box count">
              <Textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Alert>{error}</Alert>
            <div className="flex items-center justify-between">
              <span className="text-sm text-ink-2 tnum">{units} units</span>
              <Button disabled={!lines.length || !toId || busy} onClick={send}>
                {busy ? "Sending" : "Send"}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
