"use client";

import { use, useState } from "react";
import { QtyInput } from "@/components/qty-input";
import { TransferStatus } from "@/components/transfer-status";
import { Alert, Button, Card, Empty, Field, PageTitle, Table, Textarea, VariantTag } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { api, useApi } from "@/lib/client";
import { dateTime } from "@/lib/format";
import type { Transfer } from "@/lib/types";

export default function TransferPage({ params }: PageProps<"/transfers/[id]">) {
  const { id } = use(params);
  const user = useUser();
  const { data, error, reload } = useApi<{ transfer: Transfer }>(`/api/transfers/${encodeURIComponent(id)}`);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return null;
  const t = data.transfer;
  const canReceive = t.status === "IN_TRANSIT" && (user.role === "OWNER" || user.locationId === t.toLocationId);

  return (
    <>
      <PageTitle sub={`${t.from.name} → ${t.to.name}`} actions={<TransferStatus t={t} />}>
        Transfer {t.transferNo}
      </PageTitle>

      <dl className="mb-6 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-ink-3">Sent</dt>
        <dd>
          {dateTime(t.sentAt)} by {t.sentBy.name}
          {t.note && <span className="text-ink-2"> · {t.note}</span>}
        </dd>
        {t.receivedAt && (
          <>
            <dt className="text-ink-3">Received</dt>
            <dd>
              {dateTime(t.receivedAt)} by {t.receivedBy?.name}
              {t.receiveNote && <span className="text-ink-2"> · {t.receiveNote}</span>}
            </dd>
          </>
        )}
      </dl>

      {canReceive ? <ReceiveForm t={t} onDone={reload} /> : <Summary t={t} />}
    </>
  );
}

function Summary({ t }: { t: Transfer }) {
  const done = t.status !== "IN_TRANSIT";
  return (
    <Card flush>
      <Table>
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Sent</th>
            {done && <th className="num">Received</th>}
            {done && <th className="num">Missing</th>}
          </tr>
        </thead>
        <tbody>
          {t.items.map((i) => {
            const missing = i.quantitySent - (i.quantityReceived ?? 0);
            return (
              <tr key={i.id}>
                <td>
                  <span className="block">{i.variant.product.name}</span>
                  <VariantTag color={i.variant.color} size={i.variant.size} sku={i.variant.sku} />
                </td>
                <td className="num">{i.quantitySent}</td>
                {done && <td className="num">{i.quantityReceived}</td>}
                {done && <td className={missing ? "num text-bad" : "num text-ink-3"}>{missing}</td>}
              </tr>
            );
          })}
        </tbody>
      </Table>
      {t.status === "IN_TRANSIT" && <p className="border-t border-line px-4 py-3 text-sm text-ink-2">Waiting for {t.to.name} to count and confirm what arrived</p>}
    </Card>
  );
}

/** The receiver counts each item; starts at what was sent so a complete delivery is one click. */
function ReceiveForm({ t, onDone }: { t: Transfer; onDone: () => void }) {
  const [counts, setCounts] = useState<Record<string, number>>(() => Object.fromEntries(t.items.map((i) => [i.variantId, i.quantitySent])));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const missing = t.items.reduce((n, i) => n + i.quantitySent - counts[i.variantId], 0);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/transfers/${t.id}/receive`, { note: note.trim() || undefined, items: t.items.map((i) => ({ variantId: i.variantId, quantityReceived: counts[i.variantId] })) });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card title="Count what arrived" flush>
      <Table>
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Sent</th>
            <th className="num">Arrived</th>
            <th className="num">Missing</th>
          </tr>
        </thead>
        <tbody>
          {t.items.map((i) => {
            const m = i.quantitySent - counts[i.variantId];
            return (
              <tr key={i.id}>
                <td>
                  <span className="block">{i.variant.product.name}</span>
                  <VariantTag color={i.variant.color} size={i.variant.size} sku={i.variant.sku} />
                </td>
                <td className="num text-ink-3">{i.quantitySent}</td>
                <td className="num">
                  <QtyInput min={0} max={i.quantitySent} value={counts[i.variantId]} onChange={(n) => setCounts((c) => ({ ...c, [i.variantId]: n }))} />
                </td>
                <td className={m ? "num text-bad" : "num text-ink-3"}>{m}</td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <div className="space-y-4 border-t border-line p-5">
        <Field label="Note" hint={missing ? "Say what happened to the missing units" : "Optional"}>
          <Textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Alert>{error}</Alert>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-ink-2">
            {missing ? <span className="text-bad tnum">{missing} {missing === 1 ? "unit" : "units"} short; only what arrived is added to stock</span> : "Everything arrived"}
          </span>
          <Button disabled={busy} onClick={confirm}>
            {busy ? "Saving" : missing ? "Confirm with shortage" : "Confirm received"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
