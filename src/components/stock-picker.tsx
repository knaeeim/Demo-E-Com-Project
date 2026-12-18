"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { type Page, type StockRow, useApi, useDebounced } from "@/lib/client";
import { taka } from "@/lib/format";
import { cx, Input, VariantTag } from "./ui";

/**
 * Search the stock of one location and pick a variant. Used by the POS, transfers and goods-in.
 * `needStock` greys out rows with nothing left (you can't sell or send what isn't there).
 */
export function StockPicker({ locationId, onPick, needStock, reserved = {} }: { locationId: string; onPick: (row: StockRow) => void; needStock?: boolean; reserved?: Record<string, number> }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const { data, loading } = useApi<Page<{ rows: StockRow[] }>>(locationId ? `/api/stock?locationId=${locationId}&pageSize=8&q=${encodeURIComponent(dq)}` : null);

  return (
    <div>
      <div className="relative">
        <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <Input aria-label="Search products" placeholder="Search product, colour or SKU" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
        {data?.rows.map((r) => {
          const left = r.quantity - (reserved[r.variantId] ?? 0);
          const disabled = needStock && left <= 0;
          return (
            <li key={r.variantId}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(r)}
                className={cx("flex w-full items-center gap-4 px-3 py-2 text-left text-sm transition-colors", disabled ? "cursor-not-allowed opacity-50" : "hover:bg-page")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{r.product}</span>
                  <span className="mt-1 block">
                    <VariantTag color={r.color} size={r.size} sku={r.sku} />
                  </span>
                </span>
                <span className="text-right tnum">
                  <span className="block">{taka(r.price)}</span>
                  <span className={cx("block text-xs", left <= 0 ? "text-bad" : "text-ink-3")}>{left <= 0 ? "None left" : `${left} in stock`}</span>
                </span>
              </button>
            </li>
          );
        })}
        {data && data.rows.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">Nothing matches</li>}
        {!data && <li className="px-3 py-6 text-center text-sm text-ink-3">{loading ? "Loading" : "Choose a location first"}</li>}
      </ul>
      {data && data.total > data.rows.length && <p className="mt-2 text-xs text-ink-3">Showing {data.rows.length} of {data.total}, search to narrow down</p>}
    </div>
  );
}
