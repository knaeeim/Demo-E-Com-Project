import { beforeEach, describe, expect, it } from "vitest";
import { closeDay, daySummary } from "@/lib/cash";
import { dhakaToday } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { createReturn } from "@/lib/returns";
import { createSale } from "@/lib/sales";
import { seed } from "../prisma/seed";

type U = { id: string; role: "OWNER" | "MANAGER"; locationId: string | null };
let dh: string, gu: string;
let dhMgr: U, owner: U;
let t450: string, t450b: string, j1850: string;

const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, role: true, locationId: true } });
const sell = (variantId: string, quantity: number, paymentMethod: "CASH" | "CARD" | "MOBILE") =>
  createSale({ locationId: dh, userId: dhMgr.id, paymentMethod, items: [{ variantId, quantity }] });

beforeEach(async () => {
  await seed(prisma);
  const locs = await prisma.location.findMany();
  dh = locs.find((l) => l.name.startsWith("Dhanmondi"))!.id;
  gu = locs.find((l) => l.name.startsWith("Gulshan"))!.id;
  [dhMgr, owner] = await Promise.all([user("dhanmondi@retail.test"), user("owner@retail.test")]);
  const v = async (price: number, skip = 0) => (await prisma.variant.findFirstOrThrow({ where: { price }, orderBy: { sku: "asc" }, skip })).id;
  [t450, t450b, j1850] = [await v(450), await v(450, 1), await v(1850)];
  await prisma.stock.updateMany({ where: { locationId: dh }, data: { quantity: 50 } });
});

describe("end of day cash", () => {
  it("expected cash = float + cash taken − cash refunded; card/mobile don't count", async () => {
    await sell(t450, 2, "CASH"); // +900 cash
    await sell(j1850, 1, "CARD"); // card, not in drawer
    await sell(t450, 1, "MOBILE"); // bKash, not in drawer
    const s = await sell(t450, 2, "CASH"); // +900 cash
    await createReturn(dhMgr, { saleId: s.id, items: [{ variantId: t450, quantity: 1 }] }); // −450 cash refund
    const ex = await sell(t450, 1, "CASH"); // +450 cash
    // exchange 450 → 1850, customer pays 1400 in cash
    await createReturn(dhMgr, { saleId: ex.id, items: [{ variantId: t450, quantity: 1 }], exchangeItems: [{ variantId: j1850, quantity: 1 }], paymentMethod: "CASH" });

    const { closing, summary } = await closeDay(dhMgr, { openingFloat: 1000, countedCash: 4100, note: "100 short?" });
    expect(Number(summary.byMethod.CASH.in)).toBe(900 + 900 + 450 + 1400);
    expect(Number(summary.byMethod.CASH.out)).toBe(450);
    expect(Number(summary.byMethod.CARD.in)).toBe(1850);
    expect(Number(summary.byMethod.MOBILE.in)).toBe(450);
    expect(Number(closing.expectedCash)).toBe(1000 + 3650 - 450); // 4200
    expect(Number(closing.difference)).toBe(-100); // short by 100
    expect(summary.salesCount).toBe(6); // 5 sales + the exchange sale
    expect(Number(summary.netSales)).toBe(900 + 1850 + 450 + 900 + 450 + 1850 - 450 - 450);
  });

  it("each outlet-day closes once; then no more sales or returns that day", async () => {
    const s = await sell(t450, 1, "CASH");
    await closeDay(dhMgr, { openingFloat: 0, countedCash: 450 });
    await expect(closeDay(dhMgr, { openingFloat: 0, countedCash: 450 })).rejects.toMatchObject({ status: 409 });
    await expect(sell(t450, 1, "CASH")).rejects.toMatchObject({ status: 409 });
    await expect(createReturn(dhMgr, { saleId: s.id, items: [{ variantId: t450, quantity: 1 }] })).rejects.toMatchObject({ status: 409 });
    // Other outlets are unaffected.
    await expect(createSale({ locationId: gu, userId: owner.id, paymentMethod: "CASH", items: [{ variantId: t450b, quantity: 1 }] })).resolves.toBeTruthy();
  });

  it("closing while sales are in flight: every sale is either counted or refused, none lost", async () => {
    const results = await Promise.allSettled([
      ...Array.from({ length: 8 }, () => sell(t450, 1, "CASH")),
      closeDay(dhMgr, { openingFloat: 0, countedCash: 0 }),
      ...Array.from({ length: 8 }, () => sell(t450, 1, "CASH")),
    ]);
    const closing = await prisma.cashClosing.findFirstOrThrow({ where: { locationId: dh } });
    const sold = await prisma.sale.count({ where: { locationId: dh } });
    expect(results[8].status).toBe("fulfilled");
    expect(Number(closing.cashSales)).toBe(sold * 450); // the snapshot includes exactly the sales that exist
    for (const r of results) if (r.status === "rejected") expect(r.reason.status).toBe(409);
  });

  it("access: manager closes only their own outlet, owner must name one, warehouse has no drawer", async () => {
    await expect(closeDay(dhMgr, { locationId: gu, openingFloat: 0, countedCash: 0 })).rejects.toMatchObject({ status: 403 });
    await expect(closeDay(owner, { openingFloat: 0, countedCash: 0 })).rejects.toMatchObject({ status: 400 });
    const wh = await prisma.location.findFirstOrThrow({ where: { type: "WAREHOUSE" } });
    await expect(closeDay(owner, { locationId: wh.id, openingFloat: 0, countedCash: 0 })).rejects.toMatchObject({ status: 400 });
    await expect(closeDay(owner, { locationId: gu, date: "2999-01-01", openingFloat: 0, countedCash: 0 })).rejects.toMatchObject({ status: 400 });
  });

  it("a day with no sales closes to the opening float", async () => {
    const s = await daySummary(prisma, dh, dhakaToday());
    expect(s.salesCount).toBe(0);
    const { closing } = await closeDay(dhMgr, { openingFloat: 500, countedCash: 500 });
    expect(Number(closing.difference)).toBe(0);
  });
});
