import type { MovementType } from "@/generated/prisma/client";
import type { Tx } from "./db";
import { HttpError } from "./http";

export const LOW_STOCK_AT = 3; // a row at or below this is "low" on screens and in the dashboard

type Change = { locationId: string; variantId: string; quantity: number; type: MovementType; refId?: string; userId?: string };

/** Adds stock and logs it in the ledger. Must run inside a transaction so both writes succeed or neither does. */
export async function addStock(tx: Tx, c: Change) {
  await tx.stock.upsert({
    where: { locationId_variantId: { locationId: c.locationId, variantId: c.variantId } },
    create: { locationId: c.locationId, variantId: c.variantId, quantity: c.quantity },
    update: { quantity: { increment: c.quantity } }, // increment = "quantity = quantity + n" in SQL, safe with parallel writers
  });
  await tx.stockMovement.create({
    data: { locationId: c.locationId, variantId: c.variantId, change: c.quantity, type: c.type, refId: c.refId, userId: c.userId },
  });
}

/**
 * Takes stock out, or fails with 409 if there isn't enough. This is what keeps stock from going negative when
 * two cashiers sell the last unit at the same moment:
 *
 *   UPDATE "Stock" SET quantity = quantity - n WHERE locationId = … AND variantId = … AND quantity >= n
 *
 * Check and write happen in ONE statement. Postgres locks the row, so a second sale of the same row waits for the
 * first transaction to finish, then re-checks `quantity >= n` against the new value. 0 rows updated = not enough.
 * (The DB CHECK quantity >= 0 is a second safety net.) Callers lock rows in a fixed order to avoid deadlocks.
 */
export async function removeStock(tx: Tx, c: Change) {
  const { count } = await tx.stock.updateMany({
    where: { locationId: c.locationId, variantId: c.variantId, quantity: { gte: c.quantity } },
    data: { quantity: { decrement: c.quantity } },
  });
  if (count === 0) {
    const row = await tx.stock.findUnique({
      where: { locationId_variantId: { locationId: c.locationId, variantId: c.variantId } },
      include: { variant: { select: { sku: true } } },
    });
    throw new HttpError(409, `Not enough stock for ${row?.variant.sku ?? "this item"}: ${row?.quantity ?? 0} left, ${c.quantity} needed`);
  }
  await tx.stockMovement.create({
    data: { locationId: c.locationId, variantId: c.variantId, change: -c.quantity, type: c.type, refId: c.refId, userId: c.userId },
  });
}

/** Merges repeated variants and sorts by id. Every multi-item stock change locks rows in this same order, so two
 *  transactions can never each hold one row the other needs (deadlock). */
export function normalizeItems<T extends { variantId: string; quantity: number }>(items: T[]) {
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.variantId, (merged.get(i.variantId) ?? 0) + i.quantity);
  return [...merged].sort(([a], [b]) => (a < b ? -1 : 1)).map(([variantId, quantity]) => ({ variantId, quantity }));
}
