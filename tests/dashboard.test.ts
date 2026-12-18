import { beforeEach, describe, expect, it } from "vitest";
import { closeDay } from "@/lib/cash";
import { getDashboard } from "@/lib/dashboard";
import { dhakaToday } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { createReturn } from "@/lib/returns";
import { createSale } from "@/lib/sales";
import { createTransfer, receiveTransfer } from "@/lib/transfers";
import { seed } from "../prisma/seed";

type U = { id: string; role: "OWNER" | "MANAGER"; locationId: string | null };
let dh: string, gu: string;
let dhMgr: U, guMgr: U, whMgr: U;
let t450: string, j1850: string;

const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, role: true, locationId: true } });

beforeEach(async () => {
  await seed(prisma);
  const locs = await prisma.location.findMany();
  dh = locs.find((l) => l.name.startsWith("Dhanmondi"))!.id;
  gu = locs.find((l) => l.name.startsWith("Gulshan"))!.id;
  [dhMgr, guMgr, whMgr] = await Promise.all(["dhanmondi", "gulshan", "wh"].map((e) => user(`${e}@retail.test`)));
  t450 = (await prisma.variant.findFirstOrThrow({ where: { price: 450 }, orderBy: { sku: "asc" } })).id;
  j1850 = (await prisma.variant.findFirstOrThrow({ where: { price: 1850 }, orderBy: { sku: "asc" } })).id;
  await prisma.stock.updateMany({ where: { locationId: { in: [dh, gu] } }, data: { quantity: 20 } });
});

describe("owner dashboard", () => {
  it("adds up a day: sales, returns, cash mismatch, transit, shortages, best seller", async () => {
    // Dhanmondi: 3 × 450 cash, 1 × 1850 card, return 1 × 450 → net 2750
    const s = await createSale({ locationId: dh, userId: dhMgr.id, paymentMethod: "CASH", items: [{ variantId: t450, quantity: 3 }] });
    await createSale({ locationId: dh, userId: dhMgr.id, paymentMethod: "CARD", items: [{ variantId: j1850, quantity: 1 }] });
    await createReturn(dhMgr, { saleId: s.id, items: [{ variantId: t450, quantity: 1 }] });
    await closeDay(dhMgr, { openingFloat: 0, countedCash: 800 }); // expected 900 → 100 short
    // Gulshan: 1 × 1850 cash, not closed
    await createSale({ locationId: gu, userId: guMgr.id, paymentMethod: "CASH", items: [{ variantId: j1850, quantity: 1 }] });
    // Transfers: one still on the way (5 × 450), one arrived 2 short (2 × 1850 missing)
    await createTransfer(whMgr, { toLocationId: gu, items: [{ variantId: t450, quantity: 5 }] });
    const t = await createTransfer(whMgr, { toLocationId: dh, items: [{ variantId: j1850, quantity: 6 }] });
    await receiveTransfer(dhMgr, t.id, { items: [{ variantId: j1850, quantityReceived: 4 }], note: "box opened" });

    const d = await getDashboard();
    const dhToday = d.today.find((o) => o.outlet === "Dhanmondi Outlet")!;
    expect(Number(dhToday.netSales)).toBe(1350 + 1850 - 450);
    expect(Number(dhToday.closing!.difference)).toBe(-100);
    expect(d.today.find((o) => o.outlet === "Gulshan Outlet")!.closing).toBeNull();
    expect(d.totals.netSalesToday).toBe(2750 + 1850);
    expect(d.trend.find((o) => o.outlet === "Dhanmondi Outlet")!.days.at(-1)).toEqual({ date: dhakaToday(), netSales: 2750 });
    expect(d.cash.mismatches).toHaveLength(1);
    expect(d.transfers.inTransit).toHaveLength(1);
    expect(d.transfers.inTransit[0]).toMatchObject({ units: 5, value: 2250, to: "Gulshan Outlet" });
    expect(d.transfers.missingUnits).toBe(2);
    expect(d.transfers.missingValue).toBe(3700);
    expect(d.topSellers[0]).toMatchObject({ units: 2 }); // 3 sold − 1 returned of t450 ties with 2 × j1850
  });

  it("flags past days that had sales but were never closed", async () => {
    const s = await createSale({ locationId: gu, userId: guMgr.id, paymentMethod: "CASH", items: [{ variantId: t450, quantity: 1 }] });
    await prisma.sale.update({ where: { id: s.id }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    const d = await getDashboard();
    expect(d.cash.unclosedDays).toEqual([{ outlet: "Gulshan Outlet", date: new Date(Date.now() - 2 * 86_400_000 + 6 * 3_600_000).toISOString().slice(0, 10) }]);
  });

  it("low stock counts per outlet and shows what the warehouse could send", async () => {
    await prisma.stock.update({ where: { locationId_variantId: { locationId: dh, variantId: t450 } }, data: { quantity: 0 } });
    await prisma.stock.update({ where: { locationId_variantId: { locationId: gu, variantId: t450 } }, data: { quantity: 2 } });
    const d = await getDashboard();
    expect(d.stock.lowByOutlet.find((o) => o.outlet === "Dhanmondi Outlet")).toMatchObject({ outOfStock: 1, low: 0 });
    expect(d.stock.lowByOutlet.find((o) => o.outlet === "Gulshan Outlet")).toMatchObject({ outOfStock: 0, low: 1 });
    expect(d.stock.lowItems[0]).toMatchObject({ outlet: "Dhanmondi Outlet", quantity: 0 });
    expect(d.stock.lowItems[0].warehouse).toBeGreaterThan(0);
  });
});
