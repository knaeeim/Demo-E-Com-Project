import { Prisma, type PaymentMethod } from "@/generated/prisma/client";
import { prisma } from "./db";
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
  items: { include: { variant: { include: { product: { select: { name: true } } } } } },
} satisfies Prisma.SaleInclude;

/** Sells at an outlet: takes the stock, records the sale and its ledger rows, all-or-nothing. */
export async function createSale(input: SaleInput) {
  // Same requestId again (double click, network retry): return the sale already made instead of selling twice.
  if (input.requestId) {
    const existing = await prisma.sale.findUnique({ where: { requestId: input.requestId }, include: saleInclude });
    if (existing) return existing;
  }

  const location = await prisma.location.findUnique({ where: { id: input.locationId } });
  if (location?.type !== "OUTLET") throw new HttpError(400, "Sales happen at outlets only");

  const items = normalizeItems(input.items);
  // Prices come from the database, never from the request.
  const variants = await prisma.variant.findMany({ where: { id: { in: items.map((i) => i.variantId) } } });
  const price = new Map(variants.map((v) => [v.id, v.price]));
  if (price.size !== items.length) throw new HttpError(400, "Unknown variant in the cart");
  const total = items.reduce((sum, i) => sum.add(price.get(i.variantId)!.mul(i.quantity)), new Prisma.Decimal(0));

  try {
    return await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.create({
        data: {
          locationId: input.locationId,
          userId: input.userId,
          paymentMethod: input.paymentMethod,
          total,
          requestId: input.requestId,
          items: { create: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity, unitPrice: price.get(i.variantId)! })) },
        },
      });
      for (const i of items) {
        await removeStock(tx, { ...i, locationId: input.locationId, type: "SALE", refId: sale.id, userId: input.userId });
      }
      return tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: saleInclude });
    });
  } catch (e) {
    // Two identical requests raced past the lookup above: the unique requestId stopped the second; return the first.
    if (input.requestId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return prisma.sale.findUniqueOrThrow({ where: { requestId: input.requestId }, include: saleInclude });
    }
    throw e;
  }
}
