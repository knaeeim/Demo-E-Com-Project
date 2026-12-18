"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LocationPicker } from "@/components/location-picker";
import { Badge, Card, Empty, Input, PageTitle, Pager, Table, VariantTag } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { type Page, type StockRow, useApi, useDebounced } from "@/lib/client";
import { taka } from "@/lib/format";

export default function StockPage() {
  const user = useUser();
  const [locationId, setLocationId] = useState("");
  const [q, setQ] = useState("");
  const [low, setLow] = useState(false);
  const [page, setPage] = useState(1);
  const dq = useDebounced(q.trim());

  const params = new URLSearchParams({ page: String(page), pageSize: "50", q: dq, ...(low && { low: "1" }), ...(locationId && { locationId }) });
  const { data, error, stale } = useApi<Page<{ rows: StockRow[]; lowStockAt: number }>>(`/api/stock?${params}`);
  const shown = data ?? stale;
  const showLocation = user.role === "OWNER" && !locationId;
  const canReceive = user.role === "OWNER" || user.location?.type === "WAREHOUSE";

  return (
    <>
      <PageTitle
        sub={user.role === "OWNER" ? "Every location, or pick one" : user.location?.name}
        actions={
          canReceive && (
            <Link href="/stock/receive" className="inline-flex h-9 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700">
              Receive from supplier
            </Link>
          )
        }
      >
        Stock
      </PageTitle>

      <Card flush>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <div className="relative w-72">
            <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
            <Input
              aria-label="Search"
              placeholder="Search product, colour or SKU"
              className="pl-9"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <LocationPicker
            allowAll
            value={locationId}
            onChange={(id) => {
              setLocationId(id);
              setPage(1);
            }}
          />
          <label className="flex h-9 items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--color-accent)]"
              checked={low}
              onChange={(e) => {
                setLow(e.target.checked);
                setPage(1);
              }}
            />
            Low or out of stock only
          </label>
        </div>

        {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
        <Table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Variant</th>
              {showLocation && <th>Location</th>}
              <th className="num">Price</th>
              <th className="num">On hand</th>
            </tr>
          </thead>
          <tbody>
            {shown?.rows.map((r) => (
              <tr key={r.locationId + r.variantId}>
                <td>
                  {r.product}
                  <span className="ml-2 text-xs text-ink-3">{r.category}</span>
                </td>
                <td>
                  <VariantTag color={r.color} size={r.size} sku={r.sku} />
                </td>
                {showLocation && <td className="text-ink-2">{r.location}</td>}
                <td className="num">{taka(r.price)}</td>
                <td className="num">
                  <span className="inline-flex items-center justify-end gap-2">
                    {r.quantity === 0 ? <Badge tone="red">Out</Badge> : r.quantity <= (shown.lowStockAt ?? 3) ? <Badge tone="amber">Low</Badge> : null}
                    <span className="w-10">{r.quantity}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
        {shown && shown.rows.length === 0 && <Empty>No stock matches these filters</Empty>}
        {shown && <Pager page={shown.page} pages={shown.pages} total={shown.total} onPage={setPage} />}
      </Card>
    </>
  );
}
