import { Prisma, type PaymentMethod } from "@/generated/prisma/client";
import { type Actor, requireLocation } from "./access";
import { dhakaDay, dhakaToday } from "./dates";
import { prisma, type Tx } from "./db";
import { HttpError } from "./http";

type Db = Tx | typeof prisma;
const ZERO = new Prisma.Decimal(0);
const METHODS: PaymentMethod[] = ["CASH", "CARD", "MOBILE"];

/**
 * One outlet's day in numbers. "Money in" per method is what customers actually paid (sale total minus exchange
 * credit); "money out" is refunds paid back. Gross/net sales are about goods, so an exchange counts as a sale of
 * the new item and a return of the old one.
 */
export async function daySummary(db: Db, locationId: string, date: string) {
  const createdAt = dhakaDay(date);
  const [sales, returns] = await Promise.all([
    db.sale.groupBy({ by: ["paymentMethod"], where: { locationId, createdAt }, _sum: { total: true, creditApplied: true }, _count: true }),
    db.return.groupBy({ by: ["refundMethod"], where: { locationId, createdAt }, _sum: { value: true, refundAmount: true }, _count: true }),
  ]);

  const byMethod = Object.fromEntries(
    METHODS.map((m) => {
      const s = sales.find((x) => x.paymentMethod === m);
      const r = returns.find((x) => x.refundMethod === m);
      const moneyIn = (s?._sum.total ?? ZERO).sub(s?._sum.creditApplied ?? ZERO);
      const moneyOut = r?._sum.refundAmount ?? ZERO;
      return [m, { in: moneyIn, out: moneyOut, net: moneyIn.sub(moneyOut) }];
    }),
  ) as Record<PaymentMethod, { in: Prisma.Decimal; out: Prisma.Decimal; net: Prisma.Decimal }>;

  const grossSales = sales.reduce((n, s) => n.add(s._sum.total ?? ZERO), ZERO);
  const returnsValue = returns.reduce((n, r) => n.add(r._sum.value ?? ZERO), ZERO);
  return {
    date,
    salesCount: sales.reduce((n, s) => n + s._count, 0),
    returnsCount: returns.reduce((n, r) => n + r._count, 0),
    grossSales,
    returnsValue,
    netSales: grossSales.sub(returnsValue),
    byMethod,
  };
}

/**
 * Called inside every sale/return transaction. FOR SHARE on the outlet row lets sales run side by side but makes a
 * closing (FOR UPDATE on the same row) wait for in-flight sales and hold new ones back while it counts. So a sale
 * is either in the closing's numbers or refused, never lost in between.
 */
export async function assertDayOpen(tx: Tx, locationId: string) {
  await tx.$queryRaw`SELECT id FROM "Location" WHERE id = ${locationId} FOR SHARE`;
  const closed = await tx.cashClosing.findUnique({
    where: { locationId_businessDate: { locationId, businessDate: new Date(`${dhakaToday()}T00:00:00Z`) } },
  });
  if (closed) throw new HttpError(409, "Today's cash is already closed for this outlet; no more sales or returns today");
}

/**
 * End of day: the manager counts the drawer and enters the amount. Blind count: the manager doesn't see the expected
 * amount before submitting, so the count can't be "adjusted" to match. Each outlet-day can be closed once.
 */
export async function closeDay(
  actor: Actor & { id: string },
  input: { locationId?: string; date?: string; openingFloat: number; countedCash: number; note?: string },
) {
  const locationId = requireLocation(actor, input.locationId);
  const today = dhakaToday();
  const date = input.date ?? today;
  if (date > today) throw new HttpError(400, "Can't close a future day");

  return prisma.$transaction(async (tx) => {
    const location = await tx.location.findUnique({ where: { id: locationId } });
    if (location?.type !== "OUTLET") throw new HttpError(400, "Only outlets have a cash drawer");
    // Wait for in-flight sales at this outlet to finish and block new ones until this transaction commits.
    await tx.$queryRaw`SELECT id FROM "Location" WHERE id = ${locationId} FOR UPDATE`;

    const s = await daySummary(tx, locationId, date);
    const opening = new Prisma.Decimal(input.openingFloat);
    const counted = new Prisma.Decimal(input.countedCash);
    const expected = opening.add(s.byMethod.CASH.net);
    try {
      const closing = await tx.cashClosing.create({
        data: {
          locationId,
          businessDate: new Date(`${date}T00:00:00Z`),
          openingFloat: opening,
          cashSales: s.byMethod.CASH.in,
          cashRefunds: s.byMethod.CASH.out,
          expectedCash: expected,
          countedCash: counted,
          difference: counted.sub(expected),
          note: input.note,
          closedById: actor.id,
        },
      });
      return { closing, summary: s };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, `${date} is already closed for this outlet`);
      throw e;
    }
  });
}
