"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, Empty, Field, Input, PageTitle, Pager, VariantTag } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { api, type Page, useApi, useDebounced } from "@/lib/client";
import { taka } from "@/lib/format";

type Product = { id: string; name: string; category: string; variants: { id: string; sku: string; size: string; color: string; price: string }[] };

export default function ProductsPage() {
  const user = useUser();
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const [page, setPage] = useState(1);
  const { data, error, stale, reload } = useApi<Page<{ products: Product[] }>>(user.role === "OWNER" ? `/api/products?page=${page}&q=${encodeURIComponent(dq)}` : null);
  const shown = data ?? stale;

  if (user.role !== "OWNER") return <Empty>Only the owner manages products</Empty>;

  return (
    <>
      <PageTitle sub="Each size and colour is its own SKU with its own stock">Products</PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card flush>
          <div className="border-b border-line px-4 py-3">
            <div className="relative max-w-sm">
              <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
              <Input aria-label="Search" placeholder="Search name, category or SKU" className="pl-9" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} />
            </div>
          </div>
          {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
          <ul className="divide-y divide-line">
            {shown?.products.map((p) => {
              const prices = [...new Set(p.variants.map((v) => Number(v.price)))];
              return (
                <li key={p.id} className="px-4 py-4">
                  <div className="flex items-baseline justify-between gap-4">
                    <p>
                      {p.name} <span className="text-sm text-ink-3">{p.category}</span>
                    </p>
                    <p className="text-sm tnum">{prices.length === 1 ? taka(prices[0]) : `${taka(Math.min(...prices))} to ${taka(Math.max(...prices))}`}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {p.variants.map((v) => (
                      <span key={v.id} title={v.sku}>
                        <VariantTag color={v.color} size={v.size} />
                      </span>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {shown && shown.products.length === 0 && <Empty>No products match</Empty>}
          {shown && <Pager page={shown.page} pages={shown.pages} total={shown.total} onPage={setPage} noun="products" />}
        </Card>
        <NewProduct onCreated={() => (setQ(""), setPage(1), reload())} />
      </div>
    </>
  );
}

const list = (s: string) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];

function NewProduct({ onCreated }: { onCreated: () => void }) {
  const [f, setF] = useState({ name: "", category: "", code: "", price: "", sizes: "", colors: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const sizes = list(f.sizes);
  const colors = list(f.colors);
  const count = sizes.length * colors.length;

  async function create() {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/products", { name: f.name, category: f.category, code: f.code, price: Number(f.price), sizes, colors });
      setMsg({ tone: "green", text: `${f.name} added with ${count} SKUs at 0 stock everywhere; receive it at the warehouse to stock it` });
      setF({ name: "", category: "", code: "", price: "", sizes: "", colors: "" });
      onCreated();
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Add a product">
      <div className="space-y-4">
        <Field label="Name">
          <Input value={f.name} onChange={set("name")} placeholder="Linen Kurta" maxLength={100} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Input value={f.category} onChange={set("category")} placeholder="Kurta" maxLength={50} />
          </Field>
          <Field label="SKU code" hint="2 to 6 letters">
            <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} placeholder="KT" maxLength={6} className="font-mono" />
          </Field>
        </div>
        <Field label="Price">
          <Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, "") })} placeholder="1250" className="tnum" />
        </Field>
        <Field label="Sizes" hint="Comma separated">
          <Input value={f.sizes} onChange={set("sizes")} placeholder="M, L, XL" />
        </Field>
        <Field label="Colours" hint="Comma separated">
          <Input value={f.colors} onChange={set("colors")} placeholder="White, Beige" />
        </Field>
        {count > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {colors.flatMap((c) => sizes.map((s) => <VariantTag key={c + s} color={c} size={s} />))}
          </div>
        )}
        <Alert tone={msg?.tone}>{msg?.text}</Alert>
        <Button className="w-full" disabled={busy || !f.name || !f.category || f.code.length < 2 || !(Number(f.price) > 0) || count === 0} onClick={create}>
          {busy ? "Saving" : count ? `Add ${count} SKUs` : "Add product"}
        </Button>
      </div>
    </Card>
  );
}
