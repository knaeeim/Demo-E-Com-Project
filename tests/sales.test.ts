import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createSale } from "@/lib/sales";
import { seed } from "../prisma/seed";

let outletId: string;
let warehouseId: string;
let cashierId: string;
let x: { id: string; price: unknown };
let y: { id: string };

const setStock = (variantId: string, quantity: number) =>
  prisma.stock.update({ where: { locationId_variantId: { locationId: outletId, variantId } }, data: { quantity } });
const stockOf = async (variantId: string) =>
  (await prisma.stock.findUniqueOrThrow({ where: { locationId_variantId: { locationId: outletId, variantId } } })).quantity;
const sell = (items: { variantId: string; quantity: number }[], extra: { requestId?: string; locationId?: string } = {}) =>
  createSale({ locationId: outletId, userId: cashierId, paymentMethod: "CASH", items, ...extra });

beforeEach(async () => {
  await seed(prisma);
  const outlet = await prisma.location.findFirstOrThrow({ where: { name: "Dhanmondi Outlet" } });
  outletId = outlet.id;
  warehouseId = (await prisma.location.findFirstOrThrow({ where: { type: "WAREHOUSE" } })).id;
  cashierId = (await prisma.user.findUniqueOrThrow({ where: { email: "dhanmondi@retail.test" } })).id;
  [x, y] = await prisma.variant.findMany({ orderBy: { sku: "asc" }, take: 2 });
});

describe("sales", () => {
  it("20 cashiers selling the last 5 units at once: exactly 5 succeed, stock ends at 0, never negative", async () => {
    await setStock(x.id, 5);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => sell([{ variantId: x.id, quantity: 1 }])));

    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(5);
    expect(failed).toHaveLength(15);
    for (const f of failed) expect(f.reason.status).toBe(409); // "not enough stock", not a crash or deadlock
    expect(await stockOf(x.id)).toBe(0);
    expect(await prisma.sale.count()).toBe(5); // failed sales left nothing behind (rolled back)
  });

  it("ledger always matches stock after concurrent sales", async () => {
    await setStock(x.id, 3);
    await Promise.allSettled(Array.from({ length: 10 }, () => sell([{ variantId: x.id, quantity: 1 }])));
    // setStock bypassed the ledger, so compare the change since then: 3 sold = -3 in SALE movements.
    const sold = await prisma.stockMovement.aggregate({ where: { variantId: x.id, locationId: outletId, type: "SALE" }, _sum: { change: true } });
    expect(sold._sum.change).toBe(-3);
    expect(await stockOf(x.id)).toBe(0);
  });

  it("multi-item sales in opposite orders don't deadlock", async () => {
    await setStock(x.id, 50);
    await setStock(y.id, 50);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        sell(i % 2 ? [{ variantId: x.id, quantity: 1 }, { variantId: y.id, quantity: 1 }] : [{ variantId: y.id, quantity: 1 }, { variantId: x.id, quantity: 1 }]),
      ),
    );
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    expect(await stockOf(x.id)).toBe(30);
    expect(await stockOf(y.id)).toBe(30);
  });

  it("one short item cancels the whole sale", async () => {
    await setStock(x.id, 10);
    await setStock(y.id, 1);
    await expect(sell([{ variantId: x.id, quantity: 2 }, { variantId: y.id, quantity: 2 }])).rejects.toMatchObject({ status: 409 });
    expect(await stockOf(x.id)).toBe(10); // x was not taken either
  });

  it("the same requestId sent twice at once sells only once", async () => {
    await setStock(x.id, 10);
    const [a, b] = await Promise.all([sell([{ variantId: x.id, quantity: 2 }], { requestId: "pos-req-123" }), sell([{ variantId: x.id, quantity: 2 }], { requestId: "pos-req-123" })]);
    expect(a.id).toBe(b.id);
    expect(await stockOf(x.id)).toBe(8);
  });

  it("a requestId already used at another outlet returns nothing of that sale", async () => {
    await setStock(x.id, 10);
    await sell([{ variantId: x.id, quantity: 1 }], { requestId: "pos-req-456" });
    const gulshan = (await prisma.location.findFirstOrThrow({ where: { name: "Gulshan Outlet" } })).id;
    await expect(sell([{ variantId: x.id, quantity: 1 }], { requestId: "pos-req-456", locationId: gulshan })).rejects.toMatchObject({ status: 409 });
  });

  it("price and total come from the database, quantities of a repeated item are merged", async () => {
    await setStock(x.id, 10);
    const sale = await sell([{ variantId: x.id, quantity: 1 }, { variantId: x.id, quantity: 2 }]);
    expect(sale.items).toHaveLength(1);
    expect(sale.items[0].quantity).toBe(3);
    expect(sale.total.toString()).toBe(String(Number(x.price) * 3));
  });

  it("the warehouse cannot sell", async () => {
    await expect(sell([{ variantId: x.id, quantity: 1 }], { locationId: warehouseId })).rejects.toMatchObject({ status: 400 });
  });
});
