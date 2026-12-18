"use client";

import Link from "next/link";
import { useState } from "react";
import { LocationPicker } from "@/components/location-picker";
import { Segmented } from "@/components/segmented";
import { TransferStatus } from "@/components/transfer-status";
import { Card, Empty, PageTitle, Pager, Table } from "@/components/ui";
import { useUser } from "@/components/user-context";
import { type Page, useApi } from "@/lib/client";
import { dateTime } from "@/lib/format";
import type { Transfer, TransferStatus as Status } from "@/lib/types";

export default function TransfersPage() {
  const user = useUser();
  const [status, setStatus] = useState<Status | "">("");
  const [locationId, setLocationId] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: "25", ...(status && { status }), ...(locationId && { locationId }) });
  const { data, error, stale } = useApi<Page<{ transfers: Transfer[] }>>(`/api/transfers?${params}`);
  const shown = data ?? stale;

  return (
    <>
      <PageTitle
        sub={user.role === "OWNER" ? "Stock moving between the warehouse and outlets" : `In and out of ${user.location?.name}`}
        actions={
          <Link href="/transfers/new" className="inline-flex h-9 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700">
            Send stock
          </Link>
        }
      >
        Transfers
      </PageTitle>
      <Card flush>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <Segmented
            label="Status"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: "", label: "All" },
              { value: "IN_TRANSIT", label: "In transit" },
              { value: "RECEIVED_WITH_SHORTAGE", label: "Short" },
              { value: "RECEIVED", label: "Received" },
            ]}
          />
          <LocationPicker
            allowAll
            value={locationId}
            onChange={(v) => {
              setLocationId(v);
              setPage(1);
            }}
          />
        </div>
        {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
        <Table>
          <thead>
            <tr>
              <th>No</th>
              <th>Route</th>
              <th>Sent</th>
              <th className="num">Units</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown?.transfers.map((t) => {
              const incoming = t.toLocationId === user.locationId;
              return (
                <tr key={t.id}>
                  <td>
                    <Link href={`/transfers/${t.id}`} className="font-mono text-accent underline-offset-4 hover:underline">
                      {t.transferNo}
                    </Link>
                  </td>
                  <td>
                    {t.from.name} <span className="text-ink-3">→</span> {t.to.name}
                  </td>
                  <td className="text-ink-2 tnum">{dateTime(t.sentAt)}</td>
                  <td className="num">{t.totals.sent}</td>
                  <td>
                    <span className="inline-flex items-center gap-2">
                      <TransferStatus t={t} />
                      {t.status === "IN_TRANSIT" && (incoming || user.role === "OWNER") && (
                        <Link href={`/transfers/${t.id}`} className="text-sm text-accent underline-offset-4 hover:underline">
                          Count and receive
                        </Link>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {shown && shown.transfers.length === 0 && <Empty>No transfers here yet</Empty>}
        {shown && <Pager page={shown.page} pages={shown.pages} total={shown.total} onPage={setPage} noun="transfers" />}
      </Card>
    </>
  );
}
