"use client";

import Link from "next/link";
import { useState } from "react";
import { LocationPicker } from "@/components/location-picker";
import { Badge, Card, Empty, Field, Input, PageTitle, Pager, Table } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { type Page, useApi } from "@/lib/client";
import { dateTime, taka } from "@/lib/format";
import { METHOD_LABEL, returnedQty, type Sale } from "@/lib/types";

export default function SalesPage() {
  const user = useUser();
  const [locationId, setLocationId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: "25", ...(locationId && { locationId }), ...(from && { from }), ...(to && { to }) });
  const { data, error, stale } = useApi<Page<{ sales: Sale[] }>>(`/api/sales?${params}`);
  const shown = data ?? stale;
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <>
      <PageTitle sub={user.role === "OWNER" ? "All outlets, newest first" : user.location?.name}>Sales</PageTitle>
      <Card flush>
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
          <Field label="From">
            <Input type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} className="w-40" />
          </Field>
          <Field label="To">
            <Input type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} className="w-40" />
          </Field>
          <LocationPicker outletsOnly allowAll value={locationId} onChange={reset(setLocationId)} />
        </div>
        {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
        <Table>
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Time</th>
              {user.role === "OWNER" && <th>Outlet</th>}
              <th>Items</th>
              <th>Payment</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown?.sales.map((s) => {
              const units = s.items.reduce((n, i) => n + i.quantity, 0);
              const back = s.items.reduce((n, i) => n + returnedQty(i), 0);
              return (
                <tr key={s.id}>
                  <td>
                    <Link href={`/sales/${s.receiptNo}`} className="font-mono text-accent underline-offset-4 hover:underline">
                      {s.receiptNo}
                    </Link>
                  </td>
                  <td className="text-ink-2 tnum">{dateTime(s.createdAt)}</td>
                  {user.role === "OWNER" && <td className="text-ink-2">{s.location.name}</td>}
                  <td>
                    <span className="tnum">{units}</span>
                    <span className="ml-2 inline-flex gap-1">
                      {Number(s.creditApplied) > 0 && <Badge>Exchange</Badge>}
                      {back > 0 && <Badge tone="accent">{back} returned</Badge>}
                    </span>
                  </td>
                  <td className="text-ink-2">{METHOD_LABEL[s.paymentMethod]}</td>
                  <td className="num">{taka(s.total)}</td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {shown && shown.sales.length === 0 && <Empty>No sales in this period</Empty>}
        {shown && <Pager page={shown.page} pages={shown.pages} total={shown.total} onPage={setPage} noun="sales" />}
      </Card>
    </>
  );
}
