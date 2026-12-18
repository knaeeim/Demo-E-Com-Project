// Demo data: 1 warehouse + 3 Dhaka outlets, an owner and one manager per location, products in sizes/colours,
// and opening stock. Wipes the database first, so it can be re-run any time (also used by the tests).
// Run with `npm run db:seed` (plain node runs the TypeScript directly).
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";

export const DEMO_PASSWORD = "password123";

const LOCATIONS = [
  { key: "wh", name: "Central Warehouse", type: "WAREHOUSE", address: "Tejgaon I/A, Dhaka", manager: "Rafiq Islam" },
  { key: "dhanmondi", name: "Dhanmondi Outlet", type: "OUTLET", address: "Road 27, Dhanmondi, Dhaka", manager: "Tanvir Ahmed" },
  { key: "gulshan", name: "Gulshan Outlet", type: "OUTLET", address: "Gulshan Avenue, Dhaka", manager: "Sadia Karim" },
  { key: "uttara", name: "Uttara Outlet", type: "OUTLET", address: "Sector 7, Uttara, Dhaka", manager: "Imran Hossain" },
] as const;

const PRODUCTS = [
  { code: "TS", name: "Basic Cotton T-Shirt", category: "T-Shirt", price: 450, sizes: ["S", "M", "L", "XL"], colors: ["Black", "White", "Navy"] },
  { code: "PL", name: "Classic Polo Shirt", category: "Polo", price: 950, sizes: ["M", "L", "XL"], colors: ["Maroon", "Olive"] },
  { code: "JN", name: "Slim Fit Denim Jeans", category: "Jeans", price: 1850, sizes: ["30", "32", "34", "36"], colors: ["Blue", "Black"] },
  { code: "PJ", name: "Eid Cotton Panjabi", category: "Panjabi", price: 2450, sizes: ["M", "L", "XL"], colors: ["Off-White", "Sky Blue"] },
  { code: "HD", name: "Fleece Hoodie", category: "Hoodie", price: 1650, sizes: ["M", "L"], colors: ["Grey", "Black"] },
];

type SeededVariant = { id: string; sku: string; price: number; qty: Record<string, number> };

/** `history: true` (used by `npm run db:seed`, not by the tests) adds two weeks of sales, returns, closings and
 * transfers so the dashboard has something to show. Today is left empty for a live demo. */
export async function seed(prisma: PrismaClient, opts: { history?: boolean } = {}) {
  // Children first (foreign keys are RESTRICT). TRUNCATE ... CASCADE also clears tables added in later steps.
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);

  const loc: Record<string, string> = {};
  for (const l of LOCATIONS) {
    loc[l.key] = (await prisma.location.create({ data: { name: l.name, type: l.type, address: l.address } })).id;
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  await prisma.user.create({ data: { name: "Nusrat Jahan", email: "owner@retail.test", passwordHash, role: "OWNER" } });
  const manager: Record<string, string> = {};
  for (const l of LOCATIONS) {
    const u = await prisma.user.create({
      data: { name: l.manager, email: `${l.key}@retail.test`, passwordHash, role: "MANAGER", locationId: loc[l.key] },
    });
    manager[l.key] = u.id;
  }

  // Opening stock: plenty in the warehouse, a handful per outlet. Deterministic numbers (no Math.random) so
  // the demo is the same every time; a few outlet rows are 0 or 1 to show low / out-of-stock states.
  let i = 0;
  const variants: SeededVariant[] = [];
  for (const p of PRODUCTS) {
    const product = await prisma.product.create({ data: { name: p.name, category: p.category } });
    for (const size of p.sizes) {
      for (const color of p.colors) {
        const variant = await prisma.variant.create({
          data: { productId: product.id, sku: `${p.code}-${color.replace(/\W/g, "").slice(0, 3).toUpperCase()}-${size}`, size, color, price: p.price },
        });
        const qty: Record<string, number> = { wh: 40 + (i % 5) * 10, dhanmondi: i % 7, gulshan: (i * 3) % 6, uttara: (i + 2) % 5 };
        i++;
        variants.push({ id: variant.id, sku: variant.sku, price: p.price, qty });
        for (const l of LOCATIONS) {
          const quantity = qty[l.key];
          await prisma.stock.create({ data: { locationId: loc[l.key], variantId: variant.id, quantity } });
          if (quantity > 0) {
            await prisma.stockMovement.create({ data: { locationId: loc[l.key], variantId: variant.id, change: quantity, type: "OPENING" } });
          }
        }
      }
    }
  }

  if (opts.history) await seedHistory(prisma, loc, manager, variants);
}

const DAY_MS = 86_400_000;
const addDays = (date: string, n: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
/** A moment on a Dhaka calendar day, `minutes` after midnight. */
const at = (date: string, minutes: number) => new Date(new Date(`${date}T00:00:00+06:00`).getTime() + minutes * 60_000);

/**
 * The last 14 days, written straight to the tables with past timestamps (the app's own functions always use "now").
 * Every stock change gets its ledger row, and the ledger never dips below zero at any point in time: sales are
 * covered by a dated OPENING top-up, so today's quantities stay as above (returned pieces add back on top).
 * Deterministic: a fixed-seed generator, no Math.random.
 */
async function seedHistory(prisma: PrismaClient, loc: Record<string, string>, manager: Record<string, string>, variants: SeededVariant[]) {
  let r = 20261218;
  const rand = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

  const today = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);
  const DAYS = 14;
  const sold = new Map<string, number>(); // "loc|variant" → units that left through sales
  const bump = (l: string, v: string, n: number) => sold.set(`${l}|${v}`, (sold.get(`${l}|${v}`) ?? 0) + n);

  for (let n = DAYS; n >= 1; n--) {
    const date = addDays(today, -n);
    const weekend = [5, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()); // Fri/Sat are busier in Dhaka
    for (const o of ["dhanmondi", "gulshan", "uttara"]) {
      const cash = { in: 0, out: 0 };
      const times = Array.from({ length: int(3, 7) + (weekend ? 3 : 0) }, () => int(11 * 60, 21 * 60)).sort((a, b) => a - b);
      const daySales: { id: string; method: "CASH" | "CARD" | "MOBILE"; items: { id: string; variantId: string; price: number }[]; at: number }[] = [];

      for (const t of times) {
        const picks = [...new Set(Array.from({ length: int(1, 2) }, () => variants[int(0, variants.length - 1)]))];
        const items = picks.map((v) => ({ v, quantity: rand() < 0.1 ? 2 : 1 }));
        const x = rand();
        const method = x < 0.6 ? "CASH" : x < 0.85 ? "CARD" : "MOBILE";
        const total = items.reduce((s, i) => s + i.v.price * i.quantity, 0);
        const sale = await prisma.sale.create({
          data: {
            locationId: loc[o],
            userId: manager[o],
            paymentMethod: method,
            total,
            createdAt: at(date, t),
            items: { create: items.map((i) => ({ variantId: i.v.id, quantity: i.quantity, unitPrice: i.v.price })) },
          },
          include: { items: true },
        });
        await prisma.stockMovement.createMany({
          data: items.map((i) => ({ locationId: loc[o], variantId: i.v.id, change: -i.quantity, type: "SALE" as const, refId: sale.id, userId: manager[o], createdAt: at(date, t) })),
        });
        items.forEach((i) => bump(loc[o], i.v.id, i.quantity));
        if (method === "CASH") cash.in += total;
        daySales.push({ id: sale.id, method, at: t, items: sale.items.map((si) => ({ id: si.id, variantId: si.variantId, price: Number(si.unitPrice) })) });
      }

      // Now and then a customer brings one item back later the same day.
      if (rand() < 0.3 && daySales.length) {
        const s = daySales[int(0, daySales.length - 1)];
        const item = s.items[0];
        const when = at(date, Math.min(s.at + int(30, 120), 21 * 60 + 30));
        const ret = await prisma.return.create({
          data: {
            saleId: s.id,
            locationId: loc[o],
            userId: manager[o],
            value: item.price,
            refundAmount: item.price,
            refundMethod: s.method,
            reason: ["Wrong size", "Colour looks different at home", "Stitching came loose"][int(0, 2)],
            createdAt: when,
            items: { create: [{ saleItemId: item.id, quantity: 1 }] },
          },
        });
        await prisma.stockMovement.create({ data: { locationId: loc[o], variantId: item.variantId, change: 1, type: "RETURN", refId: ret.id, userId: manager[o], createdAt: when } });
        await prisma.stock.update({ where: { locationId_variantId: { locationId: loc[o], variantId: item.variantId } }, data: { quantity: { increment: 1 } } });
        if (s.method === "CASH") cash.out += item.price;
      }

      // Close the day: usually the drawer matches; a few days don't, and Uttara forgot to close two days ago.
      if (o === "uttara" && n === 2) continue;
      const opening = 5000;
      const expected = opening + cash.in - cash.out;
      const off = o === "gulshan" && n === 3 ? -200 : o === "uttara" && n === 6 ? 50 : o === "dhanmondi" && n === 9 ? -500 : 0;
      await prisma.cashClosing.create({
        data: {
          locationId: loc[o],
          businessDate: new Date(`${date}T00:00:00Z`),
          openingFloat: opening,
          cashSales: cash.in,
          cashRefunds: cash.out,
          expectedCash: expected,
          countedCash: expected + off,
          difference: off,
          note: off < 0 ? "Recounted twice, still short" : off > 0 ? "Customer left change" : null,
          closedById: manager[o],
          closedAt: at(date, 21 * 60 + 40),
        },
      });
    }
  }

  // Sales came out of stock that was there before the window: record it as a dated opening top-up.
  const before = at(addDays(today, -DAYS - 1), 9 * 60);
  await prisma.stockMovement.updateMany({ where: { type: "OPENING" }, data: { createdAt: before } });
  for (const [key, units] of sold) {
    const [locationId, variantId] = key.split("|");
    await prisma.stockMovement.create({ data: { locationId, variantId, change: units, type: "OPENING", createdAt: before } });
  }

  // Transfers: one received four days ago with a unit missing, one on the road to Uttara since yesterday.
  const move = async (from: string, to: string, lines: { v: SeededVariant; sent: number; got: number | null }[], sentAt: Date, receivedAt: Date | null, note: string, receiveNote: string | null) => {
    const short = lines.some((l) => l.got !== null && l.got < l.sent);
    const t = await prisma.transfer.create({
      data: {
        fromLocationId: loc[from],
        toLocationId: loc[to],
        status: receivedAt ? (short ? "RECEIVED_WITH_SHORTAGE" : "RECEIVED") : "IN_TRANSIT",
        note,
        receiveNote,
        sentById: manager[from],
        sentAt,
        receivedById: receivedAt ? manager[to] : null,
        receivedAt,
        items: { create: lines.map((l) => ({ variantId: l.v.id, quantitySent: l.sent, quantityReceived: l.got })) },
      },
    });
    for (const l of lines) {
      await prisma.stock.update({ where: { locationId_variantId: { locationId: loc[from], variantId: l.v.id } }, data: { quantity: { decrement: l.sent } } });
      await prisma.stockMovement.create({ data: { locationId: loc[from], variantId: l.v.id, change: -l.sent, type: "TRANSFER_OUT", refId: t.id, userId: manager[from], createdAt: sentAt } });
      if (l.got) {
        await prisma.stock.update({ where: { locationId_variantId: { locationId: loc[to], variantId: l.v.id } }, data: { quantity: { increment: l.got } } });
        await prisma.stockMovement.create({ data: { locationId: loc[to], variantId: l.v.id, change: l.got, type: "TRANSFER_IN", refId: t.id, userId: manager[to], createdAt: receivedAt! } });
      }
    }
  };
  const lowAt = (k: string) => variants.filter((v) => v.qty[k] <= 1);
  const [g1, g2] = lowAt("gulshan");
  const d4 = addDays(today, -4);
  await move("wh", "gulshan", [{ v: g1, sent: 6, got: 6 }, { v: g2, sent: 4, got: 3 }], at(d4, 10 * 60), at(d4, 17 * 60 + 15), "Sundarban courier, 2 boxes", "Second box was re-taped, one piece missing");
  const [u1, u2, u3] = lowAt("uttara");
  const d1 = addDays(today, -1);
  await move("wh", "uttara", [{ v: u1, sent: 5, got: null }, { v: u2, sent: 4, got: null }, { v: u3, sent: 3, got: null }], at(d1, 16 * 60 + 30), null, "Company van", null);
}

if (import.meta.main) {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  await seed(prisma, { history: true });
  console.log(`Seeded. Logins: owner@retail.test, wh@, dhanmondi@, gulshan@, uttara@retail.test — password "${DEMO_PASSWORD}"`);
  await prisma.$disconnect();
}
