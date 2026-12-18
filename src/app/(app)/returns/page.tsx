"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useState } from "react";
import { LocationPicker } from "@/components/location-picker";
import { Badge, Button, Card, Empty, Input, PageTitle, Pager, Table } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { type Page, useApi } from "@/lib/client";
import { dateTime, taka } from "@/lib/format";
import { METHOD_LABEL, type Return } from "@/lib/types";
import { ReturnForm } from "./return-form";

export default function ReturnsPage({ searchParams }: PageProps<"/returns">) {
  const receipt = use(searchParams).receipt;
  const no = typeof receipt === "string" ? receipt : "";
  const router = useRouter();
  const [input, setInput] = useState(no);

  return (
    <>
      <PageTitle sub="Within 7 days of purchase, at the outlet that made the sale">Returns and exchanges</PageTitle>
      <form
        className="mb-6 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          router.replace(input.trim() ? `/returns?receipt=${encodeURIComponent(input.trim())}` : "/returns");
        }}
      >
        <Input aria-label="Receipt number" inputMode="numeric" placeholder="Receipt number" value={input} onChange={(e) => setInput(e.target.value)} />
        <Button type="submit" variant="secondary">
          Find
        </Button>
      </form>
      {no ? <ReturnForm key={no} receiptNo={no} /> : <RecentReturns />}
    </>
  );
}

function RecentReturns() {
  const user = useUser();
  const [locationId, setLocationId] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: "25", ...(locationId && { locationId }) });
  const { data, error, stale } = useApi<Page<{ returns: Return[] }>>(`/api/returns?${params}`);
  const shown = data ?? stale;

  return (
    <Card title="Recent returns" flush actions={<LocationPicker outletsOnly allowAll value={locationId} onChange={(v) => (setLocationId(v), setPage(1))} />}>
      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
      <Table>
        <thead>
          <tr>
            <th>Return</th>
            <th>Time</th>
            {user.role === "OWNER" && <th>Outlet</th>}
            <th>Receipt</th>
            <th className="num">Units</th>
            <th className="num">Value</th>
            <th className="num">Refunded</th>
          </tr>
        </thead>
        <tbody>
          {shown?.returns.map((r) => (
            <tr key={r.id}>
              <td className="font-mono">{r.returnNo}</td>
              <td className="text-ink-2 tnum">{dateTime(r.createdAt)}</td>
              {user.role === "OWNER" && <td className="text-ink-2">{r.location.name}</td>}
              <td>
                <Link href={`/sales/${r.sale.receiptNo}`} className="font-mono text-accent underline-offset-4 hover:underline">
                  {r.sale.receiptNo}
                </Link>
                {r.exchangeSale && (
                  <span className="ml-2">
                    <Badge>Exchanged for {r.exchangeSale.receiptNo}</Badge>
                  </span>
                )}
              </td>
              <td className="num">{r.items.reduce((n, i) => n + i.quantity, 0)}</td>
              <td className="num">{taka(r.value)}</td>
              <td className="num">
                {Number(r.refundAmount) > 0 ? (
                  <>
                    {taka(r.refundAmount)} <span className="text-ink-3">{METHOD_LABEL[r.refundMethod]}</span>
                  </>
                ) : (
                  <span className="text-ink-3">None</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      {shown && shown.returns.length === 0 && <Empty>No returns yet</Empty>}
      {shown && <Pager page={shown.page} pages={shown.pages} total={shown.total} onPage={setPage} noun="returns" />}
    </Card>
  );
}
