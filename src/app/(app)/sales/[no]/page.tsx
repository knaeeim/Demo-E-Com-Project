"use client";

import Link from "next/link";
import { use, useState } from "react";
import { Receipt } from "@/components/receipt";
import { Button, Empty, PageTitle } from "@/components/ui";
import { useApi } from "@/lib/client";
import { returnDeadline } from "@/lib/return-policy";
import { returnedQty, type Sale } from "@/lib/types";

export default function SalePage({ params }: PageProps<"/sales/[no]">) {
  const { no } = use(params);
  const { data, error } = useApi<{ sale: Sale }>(`/api/sales/${encodeURIComponent(no)}`);
  const [now] = useState(() => Date.now()); // read once when the page opens
  if (error) return <Empty>{error}</Empty>;
  if (!data) return null;
  const s = data.sale;
  const open = now <= returnDeadline(new Date(s.createdAt)).getTime();
  const anyLeft = s.items.some((i) => i.quantity > returnedQty(i));

  return (
    <>
      <PageTitle
        sub={s.location.name}
        actions={
          <>
            <Button variant="secondary" onClick={() => window.print()}>
              Print
            </Button>
            {open && anyLeft && (
              <Link href={`/returns?receipt=${s.receiptNo}`} className="inline-flex h-9 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700">
                Return or exchange
              </Link>
            )}
          </>
        }
      >
        Receipt {s.receiptNo}
      </PageTitle>
      <Receipt sale={s} />
    </>
  );
}
