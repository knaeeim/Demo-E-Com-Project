import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createReturn, returnDeadline } from "@/lib/returns";
import { createSale } from "@/lib/sales";
import { seed } from "../prisma/seed";

type U = { id: string; role: "OWNER" | "MANAGER"; locationId: string | null };
let dh: string;
let dhMgr: U, guMgr: U;
let cheap: { id: string; price: number }, pricey: { id: string; price: number }, other: { id: string; price: number };

const qty = async (variantId: string) =>
  (await prisma.stock.findUniqueOrThrow({ where: { locationId_variantId: { locationId: dh, variantId } } })).quantity;
const setQty = (variantId: string, quantity: number) =>
  prisma.stock.update({ where: { locationId_variantId: { locationId: dh, variantId } }, data: { quantity } });
const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, role: true, locationId: true } });
const sell = (variantId: string, quantity: number, paymentMethod: "CASH" | "CARD" = "CASH") =>
  createSale({ locationId: dh, userId: dhMgr.id, paymentMethod, items: [{ variantId, quantity }] });

beforeEach(async () => {
  await seed(prisma);
  dh = (await prisma.location.findFirstOrThrow({ where: { name: "Dhanmondi Outlet" } })).id;
  [dhMgr, guMgr] = await Promise.all([user("dhanmondi@retail.test"), user("gulshan@retail.test")]);
  const byPrice = async (price: number, skip = 0) => {
    const v = await prisma.variant.findFirstOrThrow({ where: { price }, orderBy: { sku: "asc" }, skip });
    return { id: v.id, price };
  };
  [cheap, pricey, other] = [await byPrice(450), await byPrice(1850), await byPrice(450, 1)];
  for (const v of [cheap, pricey, other]) await setQty(v.id, 10);
});

describe("returns", () => {
  it("refunds the price paid, puts goods back in stock, refund goes to the original payment method", async () => {
    const sale = await sell(cheap.id, 3, "CARD");
    await prisma.variant.update({ where: { id: cheap.id }, data: { price: 999 } }); // price changed since
    const r = await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 2 }], reason: "too small" });
    expect(Number(r.value)).toBe(900);
    expect(Number(r.refundAmount)).toBe(900);
    expect(r.refundMethod).toBe("CARD");
    expect(await qty(cheap.id)).toBe(10 - 3 + 2);
  });

  it("can't return more than was bought, across several returns", async () => {
    const sale = await sell(cheap.id, 2);
    await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }] });
    await expect(createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 2 }] })).rejects.toMatchObject({ status: 400 });
    await expect(createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: pricey.id, quantity: 1 }] })).rejects.toMatchObject({ status: 400 }); // not on receipt
  });

  it("two returns of the same receipt at the same moment can't over-return", async () => {
    const sale = await sell(cheap.id, 1);
    const results = await Promise.allSettled([1, 2, 3].map(() => createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }] })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await qty(cheap.id)).toBe(10);
  });

  it("7-day rule: allowed through the 7th day after purchase, refused after", async () => {
    const sale = await sell(cheap.id, 2);
    const at = (daysAgo: number) => prisma.sale.update({ where: { id: sale.id }, data: { createdAt: new Date(Date.now() - daysAgo * 86_400_000) } });
    await at(7);
    await expect(createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }] })).resolves.toBeTruthy();
    await at(9);
    await expect(createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }] })).rejects.toMatchObject({ status: 400 });
  });

  it("deadline is the end of the 7th Dhaka calendar day", () => {
    // 1 Dec 2026, 23:30 Dhaka (17:30 UTC) → 8 Dec 23:59:59.999 Dhaka (17:59:59.999 UTC)
    expect(returnDeadline(new Date("2026-12-01T17:30:00Z")).toISOString()).toBe("2026-12-08T17:59:59.999Z");
    // 2 Dec 00:10 Dhaka (1 Dec 18:10 UTC) is already the next Dhaka day → 9 Dec
    expect(returnDeadline(new Date("2026-12-01T18:10:00Z")).toISOString()).toBe("2026-12-09T17:59:59.999Z");
  });

  it("another outlet's manager can't return it", async () => {
    const sale = await sell(cheap.id, 1);
    await expect(createReturn(guMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }] })).rejects.toMatchObject({ status: 404 });
  });
});

describe("exchanges", () => {
  it("same price (other size/colour): no money changes hands", async () => {
    const sale = await sell(cheap.id, 1);
    const r = await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }], exchangeItems: [{ variantId: other.id, quantity: 1 }] });
    expect(Number(r.refundAmount)).toBe(0);
    expect(Number(r.exchangeSale!.total)).toBe(450);
    expect(Number(r.exchangeSale!.creditApplied)).toBe(450); // fully paid by the returned item
    expect(await qty(cheap.id)).toBe(10);
    expect(await qty(other.id)).toBe(9);
  });

  it("dearer item: customer pays only the difference", async () => {
    const sale = await sell(cheap.id, 1);
    const r = await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }], exchangeItems: [{ variantId: pricey.id, quantity: 1 }], paymentMethod: "CASH" });
    const s = r.exchangeSale!;
    expect(Number(s.total) - Number(s.creditApplied)).toBe(1850 - 450);
    expect(Number(r.refundAmount)).toBe(0);
  });

  it("cheaper item: the rest is refunded", async () => {
    const sale = await sell(pricey.id, 1);
    const r = await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: pricey.id, quantity: 1 }], exchangeItems: [{ variantId: cheap.id, quantity: 1 }] });
    expect(Number(r.refundAmount)).toBe(1850 - 450);
    expect(Number(r.exchangeSale!.creditApplied)).toBe(450);
  });

  it("new item out of stock: the whole exchange is cancelled, nothing returned", async () => {
    const sale = await sell(cheap.id, 1);
    await setQty(other.id, 0);
    await expect(createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }], exchangeItems: [{ variantId: other.id, quantity: 1 }] })).rejects.toMatchObject({ status: 409 });
    expect(await qty(cheap.id)).toBe(9);
    expect(await prisma.return.count()).toBe(0);
  });

  it("an exchange receipt refunds only the money paid on it, never the exchange credit", async () => {
    // Card purchase 450 → exchanged for 1850, customer pays 1400 cash.
    const sale = await sell(cheap.id, 1, "CARD");
    const ex = await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }], exchangeItems: [{ variantId: pricey.id, quantity: 1 }], paymentMethod: "CASH" });
    const exSale = ex.exchangeSale!;
    // Refunding the full 1850 in cash would turn the 450 card payment into cash from the till.
    await expect(createReturn(dhMgr, { saleId: exSale.id, items: [{ variantId: pricey.id, quantity: 1 }] })).rejects.toMatchObject({ status: 400 });
    // Exchanging it again for something cheaper is fine; the refund (1400) fits what was paid.
    const again = await createReturn(dhMgr, { saleId: exSale.id, items: [{ variantId: pricey.id, quantity: 1 }], exchangeItems: [{ variantId: cheap.id, quantity: 1 }] });
    expect(Number(again.refundAmount)).toBe(1400);
    expect(again.refundMethod).toBe("CASH");
  });

  it("exchanging again doesn't restart the 7 days: the window follows the original purchase", async () => {
    const sale = await sell(cheap.id, 1);
    const ex = await createReturn(dhMgr, { saleId: sale.id, items: [{ variantId: cheap.id, quantity: 1 }], exchangeItems: [{ variantId: other.id, quantity: 1 }] });
    await prisma.sale.update({ where: { id: sale.id }, data: { createdAt: new Date(Date.now() - 9 * 86_400_000) } });
    await expect(createReturn(dhMgr, { saleId: ex.exchangeSale!.id, items: [{ variantId: other.id, quantity: 1 }] })).rejects.toMatchObject({ status: 400 });
  });
});
