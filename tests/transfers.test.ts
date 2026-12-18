import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createTransfer, receiveTransfer } from "@/lib/transfers";
import { seed } from "../prisma/seed";

type U = { id: string; role: "OWNER" | "MANAGER"; locationId: string | null };
let wh: string, dh: string, gu: string;
let whMgr: U, dhMgr: U, guMgr: U, owner: U;
let x: string, y: string;

const qty = async (locationId: string, variantId: string) =>
  (await prisma.stock.findUniqueOrThrow({ where: { locationId_variantId: { locationId, variantId } } })).quantity;
const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, role: true, locationId: true } });

beforeEach(async () => {
  await seed(prisma);
  const locs = await prisma.location.findMany();
  wh = locs.find((l) => l.type === "WAREHOUSE")!.id;
  dh = locs.find((l) => l.name.startsWith("Dhanmondi"))!.id;
  gu = locs.find((l) => l.name.startsWith("Gulshan"))!.id;
  [owner, whMgr, dhMgr, guMgr] = await Promise.all(["owner", "wh", "dhanmondi", "gulshan"].map((e) => user(`${e}@retail.test`)));
  [x, y] = (await prisma.variant.findMany({ orderBy: { sku: "asc" }, take: 2 })).map((v) => v.id);
});

const send = (n = 10) => createTransfer(whMgr, { toLocationId: dh, items: [{ variantId: x, quantity: n }, { variantId: y, quantity: n }] });

describe("transfers", () => {
  it("dispatch takes stock from the warehouse; it is in transit, not yet at the outlet", async () => {
    const [whBefore, dhBefore] = [await qty(wh, x), await qty(dh, x)];
    const t = await send(10);
    expect(t.status).toBe("IN_TRANSIT");
    expect(await qty(wh, x)).toBe(whBefore - 10);
    expect(await qty(dh, x)).toBe(dhBefore);
  });

  it("can't send more than the warehouse has (and nothing is half-sent)", async () => {
    const before = await qty(wh, y);
    await expect(createTransfer(whMgr, { toLocationId: dh, items: [{ variantId: y, quantity: 5 }, { variantId: x, quantity: 1_000_000 }] })).rejects.toMatchObject({ status: 409 });
    expect(await qty(wh, y)).toBe(before);
    expect(await prisma.transfer.count()).toBe(0);
  });

  it("full receipt adds everything to the outlet", async () => {
    const dhBefore = await qty(dh, x);
    const t = await send(10);
    const r = await receiveTransfer(dhMgr, t.id, { items: [{ variantId: x, quantityReceived: 10 }, { variantId: y, quantityReceived: 10 }] });
    expect(r.status).toBe("RECEIVED");
    expect(r.totals).toEqual({ sent: 20, received: 20, missing: 0 });
    expect(await qty(dh, x)).toBe(dhBefore + 10);
  });

  it("shortage: only what arrived is added, the rest is recorded as missing", async () => {
    const dhBefore = await qty(dh, x);
    const t = await send(10);
    const r = await receiveTransfer(dhMgr, t.id, { items: [{ variantId: x, quantityReceived: 7 }, { variantId: y, quantityReceived: 10 }], note: "box torn" });
    expect(r.status).toBe("RECEIVED_WITH_SHORTAGE");
    expect(r.totals).toEqual({ sent: 20, received: 17, missing: 3 });
    expect(r.items.find((i) => i.variantId === x)).toMatchObject({ quantitySent: 10, quantityReceived: 7 });
    expect(await qty(dh, x)).toBe(dhBefore + 7);
  });

  it("two people confirming at the same moment: received once only", async () => {
    const dhBefore = await qty(dh, x);
    const t = await send(10);
    const count = { items: [{ variantId: x, quantityReceived: 10 }, { variantId: y, quantityReceived: 10 }] };
    const results = await Promise.allSettled([receiveTransfer(dhMgr, t.id, count), receiveTransfer(owner, t.id, count)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r): r is PromiseRejectedResult => r.status === "rejected")!.reason.status).toBe(409);
    expect(await qty(dh, x)).toBe(dhBefore + 10);
  });

  it("rejects counts that don't match the transfer", async () => {
    const t = await send(10);
    await expect(receiveTransfer(dhMgr, t.id, { items: [{ variantId: x, quantityReceived: 10 }] })).rejects.toMatchObject({ status: 400 }); // y not counted
    await expect(receiveTransfer(dhMgr, t.id, { items: [{ variantId: x, quantityReceived: 11 }, { variantId: y, quantityReceived: 10 }] })).rejects.toMatchObject({ status: 400 }); // more than sent
  });

  it("only the destination (or owner) can receive; other outlets can't even see it", async () => {
    const t = await send(10);
    const count = { items: [{ variantId: x, quantityReceived: 10 }, { variantId: y, quantityReceived: 10 }] };
    await expect(receiveTransfer(guMgr, t.id, count)).rejects.toMatchObject({ status: 404 });
    await expect(receiveTransfer(whMgr, t.id, count)).rejects.toMatchObject({ status: 403 }); // the sender can't confirm its own delivery
  });

  it("a manager can only send from their own location", async () => {
    await expect(createTransfer(dhMgr, { fromLocationId: wh, toLocationId: gu, items: [{ variantId: x, quantity: 1 }] })).rejects.toMatchObject({ status: 403 });
  });

  it("ledger matches stock at every location after transfers", async () => {
    const t = await send(10);
    await receiveTransfer(dhMgr, t.id, { items: [{ variantId: x, quantityReceived: 6 }, { variantId: y, quantityReceived: 10 }] });
    const rows = await prisma.$queryRaw<{ ok: boolean }[]>`
      SELECT bool_and(s.quantity = COALESCE(m.total, 0)) AS ok FROM "Stock" s
      LEFT JOIN (SELECT "locationId", "variantId", SUM(change)::int AS total FROM "StockMovement" GROUP BY 1, 2) m
        ON m."locationId" = s."locationId" AND m."variantId" = s."variantId"`;
    expect(rows[0].ok).toBe(true);
  });
});
