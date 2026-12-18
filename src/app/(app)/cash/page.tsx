"use client";

import { useState } from "react";
import { LocationPicker } from "@/components/location-picker";
import { Alert, Badge, Button, Card, Empty, Field, Input, PageTitle, Pager, Table, Textarea } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { api, type Page, useApi } from "@/lib/client";
import { dhakaToday } from "@/lib/dates";
import { dateOnly, dateTime, taka } from "@/lib/format";
import { type Closing, type DaySummary, METHOD_LABEL } from "@/lib/types";

export default function CashPage() {
  const user = useUser();
  const [today] = useState(() => dhakaToday());
  const [date, setDate] = useState(today);
  const [ownerOutlet, setOwnerOutlet] = useState("");
  const locationId = user.role === "OWNER" ? ownerOutlet : user.locationId!;
  const [version, setVersion] = useState(0); // bump after closing to reload everything

  if (user.location?.type === "WAREHOUSE") return <Empty>The warehouse has no cash drawer</Empty>;

  return (
    <>
      <PageTitle
        sub={user.role === "OWNER" ? "Sales and cash per outlet, per day" : user.location?.name}
        actions={
          <>
            <LocationPicker outletsOnly value={ownerOutlet} onChange={setOwnerOutlet} />
            <Input aria-label="Business day" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value || today)} className="w-40" />
          </>
        }
      >
        Close the day
      </PageTitle>
      {!locationId ? (
        <Card>
          <Empty>Choose an outlet</Empty>
        </Card>
      ) : (
        <>
          <Day key={`${locationId}-${date}-${version}`} locationId={locationId} date={date} onClosed={() => setVersion((v) => v + 1)} />
          <History key={`h-${locationId}-${version}`} locationId={locationId} />
        </>
      )}
    </>
  );
}

function Day({ locationId, date, onClosed }: { locationId: string; date: string; onClosed: () => void }) {
  const user = useUser();
  const q = `locationId=${locationId}`;
  const existing = useApi<Page<{ closings: Closing[] }>>(`/api/cash-closings?${q}&from=${date}&to=${date}`);
  const closing = existing.data?.closings[0];
  // Blind count: a manager doesn't load the expected figures until the drawer is counted and the day closed.
  const canSeeSummary = existing.data && (closing || user.role === "OWNER");
  const summary = useApi<{ summary: DaySummary }>(canSeeSummary ? `/api/cash-closings/summary?${q}&date=${date}` : null);

  if (existing.error) return <Alert>{existing.error}</Alert>;
  if (!existing.data) return null;

  return (
    <div className="mb-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      {closing ? <Result c={closing} /> : <CountForm locationId={locationId} date={date} onClosed={onClosed} />}
      {summary.data ? (
        <Breakdown s={summary.data.summary} />
      ) : (
        !closing && (
          <Card title="Day so far">
            <p className="text-sm text-ink-2">Count the drawer first. Sales, refunds and the expected cash appear after the day is closed, so the count isn&apos;t steered by the number</p>
          </Card>
        )
      )}
    </div>
  );
}

function CountForm({ locationId, date, onClosed }: { locationId: string; date: string; onClosed: () => void }) {
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const valid = counted !== "" && Number(counted) >= 0 && Number(opening || 0) >= 0;

  async function close() {
    setBusy(true);
    setError("");
    try {
      await api("/api/cash-closings", { locationId, date, openingFloat: Number(opening || 0), countedCash: Number(counted), note: note.trim() || undefined });
      onClosed();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card title={`Count the drawer · ${dateOnly(date)}`}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Opening float" hint="Cash in the drawer when the day started">
          <Input inputMode="decimal" placeholder="0" value={opening} onChange={(e) => setOpening(e.target.value.replace(/[^\d.]/g, ""))} className="tnum" />
        </Field>
        <Field label="Counted cash" hint="Everything in the drawer now">
          <Input inputMode="decimal" placeholder="0" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^\d.]/g, ""))} className="tnum" />
        </Field>
      </div>
      <Field label="Note" className="mt-4">
        <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="mt-4 space-y-3">
        <Alert>{error}</Alert>
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-ink-3">Once closed, no more sales or returns can be recorded for this day</p>
          <Button disabled={!valid || busy} onClick={close}>
            {busy ? "Closing" : "Close the day"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Difference({ value }: { value: string | number }) {
  const d = Number(value);
  if (d === 0) return <Badge tone="green">Matches</Badge>;
  return d < 0 ? <Badge tone="red">{taka(-d)} short</Badge> : <Badge tone="amber">{taka(d)} over</Badge>;
}

function Result({ c }: { c: Closing }) {
  const rows: [string, string][] = [
    ["Opening float", taka(c.openingFloat)],
    ["Cash sales", `+ ${taka(c.cashSales)}`],
    ["Cash refunds", `− ${taka(c.cashRefunds)}`],
    ["Expected in drawer", taka(c.expectedCash)],
  ];
  return (
    <Card title={`Closed · ${dateOnly(c.businessDate)}`} actions={<Difference value={c.difference} />}>
      <dl className="space-y-2 text-sm tnum">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <dt className="text-ink-2">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between border-t border-line pt-3">
          <dt>Counted</dt>
          <dd className="text-2xl font-medium">{taka(c.countedCash)}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-ink-3">
        Closed by {c.closedBy.name}, {dateTime(c.closedAt)}
        {c.note && <> · {c.note}</>}
      </p>
    </Card>
  );
}

function Breakdown({ s }: { s: DaySummary }) {
  return (
    <Card title="Day summary" flush>
      <dl className="grid grid-cols-2 gap-4 p-5 text-sm tnum">
        <div>
          <dt className="text-ink-2">Net sales</dt>
          <dd className="mt-1 text-xl font-medium">{taka(s.netSales)}</dd>
        </div>
        <div>
          <dt className="text-ink-2">Receipts · returns</dt>
          <dd className="mt-1 text-xl font-medium">
            {s.salesCount} · {s.returnsCount}
          </dd>
        </div>
      </dl>
      <Table>
        <thead>
          <tr>
            <th>Method</th>
            <th className="num">In</th>
            <th className="num">Out</th>
            <th className="num">Net</th>
          </tr>
        </thead>
        <tbody>
          {(["CASH", "CARD", "MOBILE"] as const).map((m) => (
            <tr key={m}>
              <td>{METHOD_LABEL[m]}</td>
              <td className="num">{taka(s.byMethod[m].in)}</td>
              <td className="num text-ink-2">{taka(s.byMethod[m].out)}</td>
              <td className="num">{taka(s.byMethod[m].net)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3">Card and bKash / Nagad should match the terminal and wallet statements for the day</p>
    </Card>
  );
}

function History({ locationId }: { locationId: string }) {
  const [page, setPage] = useState(1);
  const { data, stale } = useApi<Page<{ closings: Closing[] }>>(`/api/cash-closings?locationId=${locationId}&page=${page}&pageSize=10`);
  const shown = data ?? stale;
  if (!shown || shown.total === 0) return null;
  return (
    <Card title="Past closings" flush>
      <Table>
        <thead>
          <tr>
            <th>Day</th>
            <th className="num">Expected</th>
            <th className="num">Counted</th>
            <th>Result</th>
            <th>Closed by</th>
          </tr>
        </thead>
        <tbody>
          {shown.closings.map((c) => (
            <tr key={c.id}>
              <td className="tnum">{dateOnly(c.businessDate)}</td>
              <td className="num">{taka(c.expectedCash)}</td>
              <td className="num">{taka(c.countedCash)}</td>
              <td>
                <Difference value={c.difference} />
              </td>
              <td className="text-ink-2">{c.closedBy.name}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pager page={shown.page} pages={shown.pages} total={shown.total} onPage={setPage} noun="days" />
    </Card>
  );
}
