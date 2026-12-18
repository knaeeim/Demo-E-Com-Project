import type { Transfer } from "@/lib/types";
import { Badge } from "./ui";

export function TransferStatus({ t }: { t: Pick<Transfer, "status" | "totals"> }) {
  if (t.status === "IN_TRANSIT") return <Badge tone="amber">In transit</Badge>;
  if (t.status === "RECEIVED") return <Badge tone="green">Received</Badge>;
  return <Badge tone="red">{t.totals.missing} missing</Badge>;
}
