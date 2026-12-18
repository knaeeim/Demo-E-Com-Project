import type { Prisma } from "@/generated/prisma/client";
import { type Actor, requireLocation } from "./access";
import { prisma } from "./db";
import { HttpError } from "./http";
import { addStock, normalizeItems, removeStock } from "./stock";

type User = Actor & { id: string };

export const transferInclude = {
  from: { select: { name: true, type: true } },
  to: { select: { name: true, type: true } },
  sentBy: { select: { name: true } },
  receivedBy: { select: { name: true } },
  items: { include: { variant: { include: { product: { select: { name: true } } } } }, orderBy: { variant: { sku: "asc" } } },
} satisfies Prisma.TransferInclude;

type FullTransfer = Prisma.TransferGetPayload<{ include: typeof transferInclude }>;

/** Adds unit totals so screens and reports don't have to add them up. */
export function withTotals(t: FullTransfer) {
  const sent = t.items.reduce((n, i) => n + i.quantitySent, 0);
  const received = t.status === "IN_TRANSIT" ? null : t.items.reduce((n, i) => n + (i.quantityReceived ?? 0), 0);
  return { ...t, totals: { sent, received, missing: received === null ? null : sent - received } };
}

/** A manager sees transfers leaving or arriving at their location; the owner sees all. */
export function canSee(actor: Actor, t: { fromLocationId: string; toLocationId: string }) {
  return actor.role === "OWNER" || actor.locationId === t.fromLocationId || actor.locationId === t.toLocationId;
}

/**
 * Dispatch: stock leaves the source now (same atomic, never-negative removal as a sale) and is "in transit":
 * in no location's stock until the destination confirms what arrived.
 */
export async function createTransfer(
  actor: User,
  input: { fromLocationId?: string; toLocationId: string; items: { variantId: string; quantity: number }[]; note?: string },
) {
  const fromLocationId = requireLocation(actor, input.fromLocationId);
  if (fromLocationId === input.toLocationId) throw new HttpError(400, "Source and destination must be different");
  if (!(await prisma.location.findUnique({ where: { id: input.toLocationId } }))) throw new HttpError(400, "Unknown destination");
  const items = normalizeItems(input.items);

  return prisma.$transaction(async (tx) => {
    const t = await tx.transfer.create({
      data: {
        fromLocationId,
        toLocationId: input.toLocationId,
        note: input.note,
        sentById: actor.id,
        items: { create: items.map((i) => ({ variantId: i.variantId, quantitySent: i.quantity })) },
      },
    });
    for (const i of items) {
      await removeStock(tx, { ...i, locationId: fromLocationId, type: "TRANSFER_OUT", refId: t.id, userId: actor.id });
    }
    return withTotals(await tx.transfer.findUniqueOrThrow({ where: { id: t.id }, include: transferInclude }));
  });
}

/**
 * Receive: the destination counts what actually arrived, item by item. Only that count is added to its stock.
 * If less arrived than was sent, the transfer is RECEIVED_WITH_SHORTAGE and the difference stays on the items
 * as "missing in transit" for the owner to follow up. A transfer can be received only once.
 */
export async function receiveTransfer(
  actor: User,
  transferId: string,
  input: { items: { variantId: string; quantityReceived: number }[]; note?: string },
) {
  const t = await prisma.transfer.findUnique({ where: { id: transferId }, include: { items: true } });
  if (!t || !canSee(actor, t)) throw new HttpError(404, "Transfer not found");
  if (actor.role === "MANAGER" && actor.locationId !== t.toLocationId) throw new HttpError(403, "Only the receiving location can confirm arrival");
  if (t.status !== "IN_TRANSIT") throw new HttpError(409, "This transfer was already received");

  // The count must cover exactly the items that were sent: nothing missing, nothing extra.
  const counted = new Map(input.items.map((i) => [i.variantId, i.quantityReceived]));
  if (counted.size !== input.items.length) throw new HttpError(400, "Each item may be listed once");
  for (const item of t.items) {
    const n = counted.get(item.variantId);
    if (n === undefined) throw new HttpError(400, "Count every item on the transfer (use 0 if none arrived)");
    if (n > item.quantitySent) throw new HttpError(400, "Received more than was sent; record extra stock separately");
  }
  if (counted.size !== t.items.length) throw new HttpError(400, "An item that wasn't on this transfer was counted");

  const shortage = t.items.some((i) => counted.get(i.variantId)! < i.quantitySent);

  return prisma.$transaction(async (tx) => {
    // Conditional update = the "only once" guard. Two people confirming at the same moment: the second one's
    // UPDATE waits for the first, then finds status is no longer IN_TRANSIT and changes 0 rows.
    const { count } = await tx.transfer.updateMany({
      where: { id: t.id, status: "IN_TRANSIT" },
      data: { status: shortage ? "RECEIVED_WITH_SHORTAGE" : "RECEIVED", receivedById: actor.id, receivedAt: new Date(), receiveNote: input.note },
    });
    if (count === 0) throw new HttpError(409, "This transfer was already received");

    for (const item of [...t.items].sort((a, b) => (a.variantId < b.variantId ? -1 : 1))) {
      const n = counted.get(item.variantId)!;
      await tx.transferItem.update({ where: { id: item.id }, data: { quantityReceived: n } });
      if (n > 0) await addStock(tx, { locationId: t.toLocationId, variantId: item.variantId, quantity: n, type: "TRANSFER_IN", refId: t.id, userId: actor.id });
    }
    return withTotals(await tx.transfer.findUniqueOrThrow({ where: { id: t.id }, include: transferInclude }));
  });
}
