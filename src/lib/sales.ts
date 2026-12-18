import { Prisma, type PaymentMethod } from "@/generated/prisma/client";
import { assertDayOpen } from "./cash";
import { prisma, type Tx } from "./db";
import { HttpError } from "./http";
import { normalizeItems, removeStock } from "./stock";

export type SaleInput = {
  locationId: string;
  userId: string;
  paymentMethod: PaymentMethod;
  items: { variantId: string; quantity: number }[];
  requestId?: string;
};

export const saleInclude = {
  location: { select: { name: true } },
  user: { select: { name: true } },
  items: {
    include: { variant: { include: { product: { select: { name: true } } } }, returnItems: { select: { quantity: true } } },
  },
} satisfies Prisma.SaleInclude;

/** Merges/sorts the cart and prices it from the database (never from the request). */
export async function priceCart(db: Tx | typeof prisma, cart: { variantId: string; quantity: number }[]) {
  const items = normalizeItems(cart);
  const variants = await db.variant.findMany({ where: { id: { in: items.map((i) => i.variantId) } } });
  const price = new Map(variants.map((v) => [v.id, v.price]));
  if (price.size !== items.length) throw new HttpError(400, "Unknown variant in the cart");
  const total = items.reduce((sum, i) => sum.add(price.get(i.variantId)!.mul(i.quantity)), new Prisma.Decimal(0));
  return { items: items.map((i) => ({ ...i, unitPrice: price.get(i.variantId)! })), total };
}

export async function assertOutlet(db: Tx | typeof prisma, locationId: string) {
  const location = await db.location.findUnique({ where: { id: locationId } });
  if (location?.type !== "OUTLET") throw new HttpError(400, "Sales happen at outlets only");
}

/** A repeated requestId only returns the earlier sale to the same outlet; anyone else gets no data back. */
function sameRequest<T extends { locationId: string }>(sale: T, input: SaleInput) {
  if (sale.locationId !== input.locationId) throw new HttpError(409, "This request id was already used");
  return sale;
}

/**
 * When the goods were first bought. An exchange receipt carries the date of the purchase it came from, so swapping
 * items again and again can't stretch the 7-day window.
 */
export async function purchasedAt(db: Tx | typeof prisma, sale: { id: string; createdAt: Date }) {
  let cur = sale;
  for (;;) {
    const r = await db.return.findUnique({ where: { exchangeSaleId: cur.id }, select: { sale: { select: { id: true, createdAt: true } } } });
    if (!r) return cur.createdAt;
    cur = r.sale;
  }
}

/** Money that can still go back to the customer: what they paid on this receipt (exchange credit excluded) minus refunds so far. */
export async function refundable(db: Tx | typeof prisma, sale: { id: string; total: Prisma.Decimal; creditApplied: Prisma.Decimal }) {
  const done = await db.return.aggregate({ where: { saleId: sale.id }, _sum: { refundAmount: true } });
  return sale.total.sub(sale.creditApplied).sub(done._sum.refundAmount ?? 0);
}

/** Sells at an outlet: takes the stock, records the sale and its ledger rows, all-or-nothing. */
export async function createSale(input: SaleInput) {
  // Same requestId again (double click, network retry): return the sale already made instead of selling twice.
  if (input.requestId) {
    const existing = await prisma.sale.findUnique({ where: { requestId: input.requestId }, include: saleInclude });
    if (existing) return sameRequest(existing, input);
  }

  await assertOutlet(prisma, input.locationId);
  const { items, total } = await priceCart(prisma, input.items);

  try {
    return await prisma.$transaction(async (tx) => {
      await assertDayOpen(tx, input.locationId);
      const sale = await tx.sale.create({
        data: {
          locationId: input.locationId,
          userId: input.userId,
          paymentMethod: input.paymentMethod,
          total,
          requestId: input.requestId,
          items: { create: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity, unitPrice: i.unitPrice })) },
        },
      });
      for (const i of items) {
        await removeStock(tx, { variantId: i.variantId, quantity: i.quantity, locationId: input.locationId, type: "SALE", refId: sale.id, userId: input.userId });
      }
      return tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: saleInclude });
    });
  } catch (e) {
    // Two identical requests raced past the lookup above: the unique requestId stopped the second; return the first.
    if (input.requestId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return sameRequest(await prisma.sale.findUniqueOrThrow({ where: { requestId: input.requestId }, include: saleInclude }), input);
    }
    throw e;
  }
}
