import type { MovementType } from "@/generated/prisma/client";
import type { Tx } from "./db";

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
