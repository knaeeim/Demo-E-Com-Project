import { daySummary } from "./cash";
import { dhakaDay, dhakaToday } from "./dates";
import { prisma } from "./db";
import { LOW_STOCK_AT } from "./stock";

const DAY = 86_400_000;
// The DB stores UTC; adding 6 h and taking the date gives the Dhaka calendar day (Dhaka has no DST).
const addDays = (date: string, n: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

/**
 * Everything the owner checks each day, in one call:
 * 1. today per outlet: sales, returns, money per payment method, and whether the cash was closed and matched
 * 2. net sales trend per outlet for the last N days
 * 3. cash problems: closings that didn't match, and past days with sales that were never closed
 * 4. stock in transit and goods that went missing in transfers
 * 5. low / out-of-stock items at outlets, with how many the warehouse could send
 * 6. best sellers, and stock value per location
 */
export async function getDashboard(date = dhakaToday(), days = 7) {
  const since = addDays(date, -(days - 1));
  const range = { gte: dhakaDay(since).gte, lt: dhakaDay(date).lt };
  const outlets = await prisma.location.findMany({ where: { type: "OUTLET" }, orderBy: { name: "asc" } });
  const warehouse = await prisma.location.findFirst({ where: { type: "WAREHOUSE" } });

  const [today, trendRows, closings, inTransit, shortages, lowStock, lowCounts, topSellers, stockValue] = await Promise.all([
    // 1. today per outlet (+ the closing if done)
    Promise.all(
      outlets.map(async (o) => ({
        locationId: o.id,
        outlet: o.name,
        ...(await daySummary(prisma, o.id, date)),
        closing: await prisma.cashClosing.findUnique({
          where: { locationId_businessDate: { locationId: o.id, businessDate: new Date(`${date}T00:00:00Z`) } },
          select: { expectedCash: true, countedCash: true, difference: true, closedAt: true },
        }),
      })),
    ),

    // 2. net sales (sales − returns, by goods value) per outlet per day
    prisma.$queryRaw<{ locationId: string; day: string; sales: number; returns: number }[]>`
      SELECT "locationId", day::text, SUM(sales)::float8 AS sales, SUM(returns)::float8 AS returns FROM (
        SELECT "locationId", ("createdAt" + interval '6 hours')::date AS day, total AS sales, 0 AS returns
          FROM "Sale" WHERE "createdAt" >= ${range.gte} AND "createdAt" < ${range.lt}
        UNION ALL
        SELECT "locationId", ("createdAt" + interval '6 hours')::date, 0, value
          FROM "Return" WHERE "createdAt" >= ${range.gte} AND "createdAt" < ${range.lt}
      ) x GROUP BY 1, 2`,

    // 3. closings in the window
    prisma.cashClosing.findMany({
      where: { businessDate: { gte: new Date(`${since}T00:00:00Z`), lte: new Date(`${date}T00:00:00Z`) } },
      include: { location: { select: { name: true } }, closedBy: { select: { name: true } } },
      orderBy: [{ businessDate: "desc" }],
    }),

    // 4a. in transit now
    prisma.$queryRaw<{ id: string; transferNo: number; from: string; to: string; sentAt: Date; units: number; value: number }[]>`
      SELECT t.id, t."transferNo", f.name AS "from", d.name AS "to", t."sentAt",
             SUM(i."quantitySent")::int AS units, SUM(i."quantitySent" * v.price)::float8 AS value
      FROM "Transfer" t
      JOIN "Location" f ON f.id = t."fromLocationId" JOIN "Location" d ON d.id = t."toLocationId"
      JOIN "TransferItem" i ON i."transferId" = t.id JOIN "Variant" v ON v.id = i."variantId"
      WHERE t.status = 'IN_TRANSIT'
      GROUP BY t.id, f.name, d.name ORDER BY t."sentAt"`,

    // 4b. missing in transit (received in the window)
    prisma.$queryRaw<{ id: string; transferNo: number; from: string; to: string; receivedAt: Date; receiveNote: string | null; missingUnits: number; missingValue: number }[]>`
      SELECT t.id, t."transferNo", f.name AS "from", d.name AS "to", t."receivedAt", t."receiveNote",
             SUM(i."quantitySent" - i."quantityReceived")::int AS "missingUnits",
             SUM((i."quantitySent" - i."quantityReceived") * v.price)::float8 AS "missingValue"
      FROM "Transfer" t
      JOIN "Location" f ON f.id = t."fromLocationId" JOIN "Location" d ON d.id = t."toLocationId"
      JOIN "TransferItem" i ON i."transferId" = t.id JOIN "Variant" v ON v.id = i."variantId"
      WHERE t.status = 'RECEIVED_WITH_SHORTAGE' AND t."receivedAt" >= ${range.gte} AND t."receivedAt" < ${range.lt}
      GROUP BY t.id, f.name, d.name ORDER BY t."receivedAt" DESC`,

    // 5. low stock at outlets, with warehouse quantity of the same variant (what could be sent)
    prisma.$queryRaw<{ outlet: string; sku: string; product: string; quantity: number; warehouse: number }[]>`
      SELECT o.name AS outlet, v.sku, p.name AS product, s.quantity, COALESCE(w.quantity, 0) AS warehouse
      FROM "Stock" s
      JOIN "Location" o ON o.id = s."locationId" AND o.type = 'OUTLET'
      JOIN "Variant" v ON v.id = s."variantId" JOIN "Product" p ON p.id = v."productId"
      LEFT JOIN "Stock" w ON w."variantId" = s."variantId" AND w."locationId" = ${warehouse?.id ?? ""}
      WHERE s.quantity <= ${LOW_STOCK_AT}
      ORDER BY s.quantity, o.name, v.sku LIMIT 50`,

    // 5b. how many variants are out / low per outlet (counted in SQL, not by loading every row)
    prisma.$queryRaw<{ outlet: string; outOfStock: number; low: number }[]>`
      SELECT o.name AS outlet, COUNT(*) FILTER (WHERE s.quantity = 0)::int AS "outOfStock",
             COUNT(*) FILTER (WHERE s.quantity > 0 AND s.quantity <= ${LOW_STOCK_AT})::int AS low
      FROM "Location" o LEFT JOIN "Stock" s ON s."locationId" = o.id
      WHERE o.type = 'OUTLET' GROUP BY o.name ORDER BY o.name`,

    // 6a. best sellers in the window (units net of returns)
    prisma.$queryRaw<{ sku: string; product: string; units: number; revenue: number }[]>`
      SELECT v.sku, p.name AS product,
             SUM(si.quantity - COALESCE(r.returned, 0))::int AS units,
             SUM((si.quantity - COALESCE(r.returned, 0)) * si."unitPrice")::float8 AS revenue
      FROM "SaleItem" si
      JOIN "Sale" s ON s.id = si."saleId" JOIN "Variant" v ON v.id = si."variantId" JOIN "Product" p ON p.id = v."productId"
      LEFT JOIN (SELECT "saleItemId", SUM(quantity) AS returned FROM "ReturnItem" GROUP BY 1) r ON r."saleItemId" = si.id
      WHERE s."createdAt" >= ${range.gte} AND s."createdAt" < ${range.lt}
      GROUP BY v.sku, p.name ORDER BY units DESC, revenue DESC LIMIT 10`,

    // 6b. stock on hand per location, at selling price
    prisma.$queryRaw<{ location: string; type: string; units: number; value: number }[]>`
      SELECT l.name AS location, l.type::text AS type, SUM(s.quantity)::int AS units, SUM(s.quantity * v.price)::float8 AS value
      FROM "Stock" s JOIN "Location" l ON l.id = s."locationId" JOIN "Variant" v ON v.id = s."variantId"
      GROUP BY l.name, l.type ORDER BY l.type DESC, l.name`,
  ]);

  // Trend: one row per outlet with a value for every day (0 when nothing happened).
  const dayList = Array.from({ length: days }, (_, i) => addDays(since, i));
  const trend = outlets.map((o) => ({
    outlet: o.name,
    days: dayList.map((d) => {
      const r = trendRows.find((x) => x.locationId === o.id && x.day === d);
      return { date: d, netSales: r ? r.sales - r.returns : 0 };
    }),
  }));

  // Cash problems: mismatched closings, and past days that had sales but were never closed.
  const closedKey = new Set(closings.map((c) => `${c.locationId}|${c.businessDate.toISOString().slice(0, 10)}`));
  const unclosedDays = trendRows
    .filter((r) => r.day < dhakaToday() && !closedKey.has(`${r.locationId}|${r.day}`))
    .map((r) => ({ outlet: outlets.find((o) => o.id === r.locationId)?.name, date: r.day }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  return {
    date,
    days,
    lowStockAt: LOW_STOCK_AT,
    today,
    totals: {
      netSalesToday: today.reduce((n, o) => n + Number(o.netSales), 0),
      netSalesPeriod: trend.reduce((n, o) => n + o.days.reduce((m, d) => m + d.netSales, 0), 0),
    },
    trend,
    cash: {
      mismatches: closings.filter((c) => !c.difference.isZero()),
      unclosedDays,
    },
    transfers: {
      inTransit: inTransit.map((t) => ({ ...t, daysOnTheWay: Math.floor((Date.now() - t.sentAt.getTime()) / DAY) })),
      shortages,
      missingUnits: shortages.reduce((n, s) => n + s.missingUnits, 0),
      missingValue: shortages.reduce((n, s) => n + s.missingValue, 0),
    },
    stock: { lowByOutlet: lowCounts, lowItems: lowStock, value: stockValue },
    topSellers,
  };
}
