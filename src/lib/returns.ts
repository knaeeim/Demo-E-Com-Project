import { Prisma, type PaymentMethod } from "@/generated/prisma/client";
import type { Actor } from "./access";
import { prisma } from "./db";
import { HttpError } from "./http";
import { assertOutlet, priceCart, purchasedAt, refundable } from "./sales";
import { assertDayOpen } from "./cash";
import { DHAKA_OFFSET, RETURN_DAYS, returnDeadline } from "./return-policy";
import { addStock, normalizeItems, removeStock } from "./stock";

export { RETURN_DAYS, returnDeadline } from "./return-policy";

export const returnInclude = {
  location: { select: { name: true } },
  user: { select: { name: true } },
  sale: { select: { receiptNo: true, paymentMethod: true, createdAt: true } },
  exchangeSale: { include: { items: { include: { variant: { include: { product: { select: { name: true } } } } } } } },
  items: { include: { saleItem: { include: { variant: { include: { product: { select: { name: true } } } } } } } },
} satisfies Prisma.ReturnInclude;

type Input = {
  saleId: string;
  items: { variantId: string; quantity: number }[]; // what the customer brings back
  exchangeItems?: { variantId: string; quantity: number }[]; // what they take instead (exchange)
  paymentMethod?: PaymentMethod; // how they pay if the new items cost more
  reason?: string;
};

/**
 * Return or exchange, all in one transaction:
 * - returned goods go back into the outlet's sellable stock, valued at the price originally paid;
 * - for an exchange the new items are taken out of stock like a sale (fails with 409 if not available, and then
 *   nothing is returned either), and the returned value is used as credit for them;
 * - the customer pays only the difference if the new items cost more, or gets the rest back if they cost less.
 * Refunds always go back the way the sale was paid (card sale → card refund), so cash can't be taken out of the
 * till against a card purchase.
 */
export async function createReturn(actor: Actor & { id: string }, input: Input) {
  const returned = normalizeItems(input.items);
  const exchange = input.exchangeItems?.length ? input.exchangeItems : null;

  // The outlet never changes on a sale, so it's safe to read before locking.
  const outlet = await prisma.sale.findUnique({ where: { id: input.saleId }, select: { locationId: true } });
  if (!outlet || (actor.role === "MANAGER" && actor.locationId !== outlet.locationId)) throw new HttpError(404, "Sale not found");

  return prisma.$transaction(async (tx) => {
    // Lock order everywhere: outlet (day open?) → sale → stock rows.
    await assertDayOpen(tx, outlet.locationId);
    // Lock the sale row: two returns against the same receipt run one after the other, so together they can never
    // return more than was bought.
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${input.saleId} FOR UPDATE`;
    const sale = await tx.sale.findUnique({ where: { id: input.saleId }, include: { items: { include: { returnItems: true } } } });
    if (!sale || (actor.role === "MANAGER" && actor.locationId !== sale.locationId)) throw new HttpError(404, "Sale not found");
    const bought = await purchasedAt(tx, sale);
    if (Date.now() > returnDeadline(bought).getTime()) {
      throw new HttpError(400, `Returns are accepted within ${RETURN_DAYS} days; these goods were bought on ${new Date(bought.getTime() + DHAKA_OFFSET).toISOString().slice(0, 10)}`);
    }

    // What's still returnable per line = bought − already returned.
    let value = new Prisma.Decimal(0);
    const lines = returned.map((r) => {
      const line = sale.items.find((i) => i.variantId === r.variantId);
      if (!line) throw new HttpError(400, "An item that isn't on this receipt can't be returned");
      const left = line.quantity - line.returnItems.reduce((n, x) => n + x.quantity, 0);
      if (r.quantity > left) throw new HttpError(400, `Only ${left} of this item can still be returned`);
      value = value.add(line.unitPrice.mul(r.quantity));
      return { saleItemId: line.id, variantId: r.variantId, quantity: r.quantity };
    });

    let exchangeSale: { id: string } | null = null;
    let credit = new Prisma.Decimal(0);
    let newItems: { variantId: string; quantity: number }[] = [];
    if (exchange) {
      await assertOutlet(tx, sale.locationId);
      const cart = await priceCart(tx, exchange);
      credit = Prisma.Decimal.min(value, cart.total);
      newItems = cart.items;
      exchangeSale = await tx.sale.create({
        data: {
          locationId: sale.locationId,
          userId: actor.id,
          // Paid with this method only if there's a difference to pay; otherwise it's all credit.
          paymentMethod: input.paymentMethod ?? sale.paymentMethod,
          total: cart.total,
          creditApplied: credit,
          items: { create: cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity, unitPrice: i.unitPrice })) },
        },
      });
    }

    // Money only goes back up to what was paid on this receipt. On an exchange receipt part was paid with credit
    // from an earlier return, which was already settled the way that sale was paid; refunding it again here (maybe
    // in cash, against a card purchase) would pay it out twice or turn card money into cash from the till.
    const maxRefund = await refundable(tx, sale);
    if (value.sub(credit).gt(maxRefund)) {
      throw new HttpError(400, `At most ৳${maxRefund.toFixed(0)} can be refunded on this receipt (the rest was exchange credit); exchange the items for others instead`);
    }

    const ret = await tx.return.create({
      data: {
        saleId: sale.id,
        locationId: sale.locationId,
        userId: actor.id,
        value,
        refundAmount: value.sub(credit),
        refundMethod: sale.paymentMethod,
        reason: input.reason,
        exchangeSaleId: exchangeSale?.id,
        items: { create: lines.map((l) => ({ saleItemId: l.saleItemId, quantity: l.quantity })) },
      },
    });

    // All stock changes in one variant-id order (returns in, exchange items out), the same lock order as sales,
    // so a return/exchange and a sale can't deadlock. For the same variant, put back before taking out.
    const ops = [
      ...lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, in: true })),
      ...newItems.map((n) => ({ variantId: n.variantId, quantity: n.quantity, in: false })),
    ].sort((a, b) => (a.variantId === b.variantId ? Number(b.in) - Number(a.in) : a.variantId < b.variantId ? -1 : 1));
    for (const op of ops) {
      const change = { locationId: sale.locationId, variantId: op.variantId, quantity: op.quantity, userId: actor.id };
      if (op.in) await addStock(tx, { ...change, type: "RETURN", refId: ret.id });
      else await removeStock(tx, { ...change, type: "SALE", refId: exchangeSale!.id });
    }

    return tx.return.findUniqueOrThrow({ where: { id: ret.id }, include: returnInclude });
  });
}
