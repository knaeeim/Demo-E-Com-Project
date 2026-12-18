"use client";

import Link from "next/link";
import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Badge, Card, Empty, Input, PageTitle, Stat, Table } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { useApi } from "@/lib/client";
import { dhakaToday } from "@/lib/dates";
import { dateOnly, dateTime, taka } from "@/lib/format";
import { SalesChart } from "./sales-chart";

type Num = number | string;
type Dashboard = {
  date: string;
  days: number;
  lowStockAt: number;
  today: { locationId: string; outlet: string; salesCount: number; returnsCount: number; netSales: Num; closing: { difference: Num; closedAt: string } | null }[];
  totals: { netSalesToday: number; netSalesPeriod: number };
  trend: { outlet: string; days: { date: string; netSales: number }[] }[];
  cash: { mismatches: { id: string; businessDate: string; difference: Num; location: { name: string }; closedBy: { name: string } }[]; unclosedDays: { outlet?: string; date: string }[] };
  transfers: {
    inTransit: { id: string; transferNo: number; from: string; to: string; sentAt: string; units: number; value: number; daysOnTheWay: number }[];
    shortages: { id: string; transferNo: number; from: string; to: string; receivedAt: string; receiveNote: string | null; missingUnits: number; missingValue: number }[];
    missingUnits: number;
    missingValue: number;
  };
  stock: { lowByOutlet: { outlet: string; outOfStock: number; low: number }[]; lowItems: { outlet: string; sku: string; product: string; quantity: number; warehouse: number }[]; value: { location: string; units: number; value: number }[] };
  topSellers: { sku: string; product: string; units: number; revenue: number }[];
};

export default function DashboardPage() {
  const user = useUser();
  const [today] = useState(() => dhakaToday());
  const [now] = useState(() => Date.now()); // read once per visit, for "x h on the way"
  const [date, setDate] = useState(today);
  const [days, setDays] = useState("7");
  const { data, error, stale } = useApi<Dashboard>(user.role === "OWNER" ? `/api/dashboard?date=${date}&days=${days}` : null);
  const d = data ?? stale;

  if (user.role !== "OWNER") return <Empty>The dashboard is for the owner</Empty>;
  if (error) return <Empty>{error}</Empty>;
  if (!d) return null;

  const units = d.transfers.inTransit.reduce((n, t) => n + t.units, 0);
  const closed = d.today.filter((o) => o.closing).length;

  return (
    <>
      <PageTitle
        sub={date === today ? "Today across all outlets" : dateOnly(date)}
        actions={
          <>
            <Segmented label="Period" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} />
            <Input aria-label="Day" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value || today)} className="w-40" />
          </>
        }
      >
        Dashboard
      </PageTitle>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={date === today ? "Net sales today" : "Net sales that day"} value={taka(d.totals.netSalesToday)} sub={`${d.today.reduce((n, o) => n + o.salesCount, 0)} receipts, ${d.today.reduce((n, o) => n + o.returnsCount, 0)} returns`} />
        <Stat label={`Net sales, last ${d.days} days`} value={taka(d.totals.netSalesPeriod)} sub={`${dateOnly(d.trend[0]?.days[0]?.date ?? date)} to ${dateOnly(date)}`} />
        <Stat label="Cash closed" value={`${closed} of ${d.today.length}`} sub={d.cash.mismatches.length ? `${plural(d.cash.mismatches.length, "closing")} off in ${d.days} days` : "No mismatches in the period"} />
        <Stat label="Missing in transit" value={taka(d.transfers.missingValue)} sub={`${plural(d.transfers.missingUnits, "unit")} in ${d.days} days · ${plural(units, "unit")} on the way now`} tone={d.transfers.missingUnits ? "bad" : undefined} />
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card title="Net sales per day">
          <SalesChart trend={d.trend} selected={date} />
        </Card>
        <Card title="Outlets" flush>
          <ul className="divide-y divide-line">
            {d.today.map((o) => {
              const s = d.stock.lowByOutlet.find((x) => x.outlet === o.outlet);
              return (
                <li key={o.locationId} className="px-5 py-4">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-medium">{o.outlet}</span>
                    <span className="tnum">{taka(o.netSales)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <CashBadge closing={o.closing} past={date < today} />
                    {s && s.outOfStock > 0 && <Badge tone="red">{s.outOfStock} out of stock</Badge>}
                    {s && s.low > 0 && <Badge tone="amber">{s.low} low</Badge>}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-2">
        <Card title="Cash to check" flush>
          {d.cash.mismatches.length === 0 && d.cash.unclosedDays.length === 0 ? (
            <Empty>Every closed day matched and none were left open</Empty>
          ) : (
            <Table>
              <tbody>
                {d.cash.mismatches.map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap tnum">{dateOnly(c.businessDate)}</td>
                    <td>{short(c.location.name)}</td>
                    <td className="text-ink-2">{c.closedBy.name}</td>
                    <td className="num">
                      <Diff value={c.difference} />
                    </td>
                  </tr>
                ))}
                {d.cash.unclosedDays.map((u) => (
                  <tr key={`${u.outlet}${u.date}`}>
                    <td className="whitespace-nowrap tnum">{dateOnly(u.date)}</td>
                    <td>{short(u.outlet ?? "")}</td>
                    <td />
                    <td className="num">
                      <Badge tone="amber">Never closed</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title="Transfers" flush actions={<Link href="/transfers" className="text-sm text-accent underline-offset-4 hover:underline">All transfers</Link>}>
          {d.transfers.inTransit.length === 0 && d.transfers.shortages.length === 0 ? (
            <Empty>Nothing on the way and nothing missing</Empty>
          ) : (
            <Table>
              <tbody>
                {d.transfers.inTransit.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/transfers/${t.id}`} className="font-mono text-accent underline-offset-4 hover:underline">
                        {t.transferNo}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">
                      {short(t.from)} <span className="text-ink-3">→</span> {short(t.to)}
                    </td>
                    <td className="num">{plural(t.units, "unit")}</td>
                    <td className="num">
                      <Badge tone={t.daysOnTheWay >= 2 ? "red" : "amber"}>{t.daysOnTheWay >= 1 ? `${plural(t.daysOnTheWay, "day")} on the way` : `${Math.max(1, Math.round((now - new Date(t.sentAt).getTime()) / 3_600_000))} h on the way`}</Badge>
                    </td>
                  </tr>
                ))}
                {d.transfers.shortages.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/transfers/${t.id}`} className="font-mono text-accent underline-offset-4 hover:underline">
                        {t.transferNo}
                      </Link>
                    </td>
                    <td>
                      <span className="whitespace-nowrap">
                        {short(t.from)} <span className="text-ink-3">→</span> {short(t.to)}
                      </span>
                      <span className="block text-xs text-ink-3">
                        {dateTime(t.receivedAt)}
                        {t.receiveNote && ` · ${t.receiveNote}`}
                      </span>
                    </td>
                    <td className="num">{taka(t.missingValue)}</td>
                    <td className="num">
                      <Badge tone="red">{t.missingUnits} missing</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title={`Low at outlets (${d.lowStockAt} or fewer)`} flush actions={<Link href="/stock" className="text-sm text-accent underline-offset-4 hover:underline">Stock</Link>}>
          {d.stock.lowItems.length === 0 ? (
            <Empty>Every outlet is stocked</Empty>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              <Table>
                <thead>
                  <tr>
                    <th>Outlet</th>
                    <th>Item</th>
                    <th className="num">Left</th>
                    <th className="num">Warehouse</th>
                  </tr>
                </thead>
                <tbody>
                  {d.stock.lowItems.map((s) => (
                    <tr key={s.outlet + s.sku}>
                      <td className="text-ink-2">{s.outlet.replace(" Outlet", "")}</td>
                      <td>
                        {s.product}
                        <span className="block font-mono text-xs whitespace-nowrap text-ink-3">{s.sku}</span>
                      </td>
                      <td className={s.quantity === 0 ? "num text-bad" : "num"}>{s.quantity}</td>
                      <td className="num text-ink-2">{s.warehouse}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card title={`Best sellers, last ${d.days} days`}>
            {d.topSellers.length === 0 ? (
              <p className="text-sm text-ink-3">No sales in this period</p>
            ) : (
              <ol className="space-y-3">
                {d.topSellers.map((t) => (
                  <li key={t.sku}>
                    <div className="flex items-baseline justify-between gap-4 text-sm">
                      <span className="min-w-0 truncate">
                        {t.product} <span className="font-mono text-xs text-ink-3">{t.sku}</span>
                      </span>
                      <span className="shrink-0 tnum">
                        {t.units} <span className="text-ink-3">· {taka(t.revenue)}</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1 rounded-full bg-raised">
                      <div className="h-1 rounded-full bg-ink/30" style={{ width: `${(t.units / Math.max(1, d.topSellers[0].units)) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card title="Stock on hand, at selling price" flush>
            <Table>
              <tbody>
                {d.stock.value.map((v) => (
                  <tr key={v.location}>
                    <td>{v.location}</td>
                    <td className="num text-ink-2">{plural(v.units, "unit")}</td>
                    <td className="num">{taka(v.value)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}

const short = (name: string) => name.replace(/ (Outlet|Warehouse)$/, "");
const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

function Diff({ value }: { value: Num }) {
  const n = Number(value);
  return n < 0 ? <Badge tone="red">{taka(-n)} short</Badge> : <Badge tone="amber">{taka(n)} over</Badge>;
}

function CashBadge({ closing, past }: { closing: { difference: Num } | null; past: boolean }) {
  if (!closing) return past ? <Badge tone="amber">Not closed</Badge> : <span>Cash not closed yet</span>;
  return Number(closing.difference) === 0 ? <Badge tone="green">Cash matched</Badge> : <Diff value={closing.difference} />;
}
