import type { NextRequest } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { scopeLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";
import { pageInfo, paging } from "@/lib/paging";
import { LOW_STOCK_AT } from "@/lib/stock";

// GET /api/stock?locationId=&q=&low=1&page=1&pageSize=50
// Manager: always their own location. Owner: one location, or every location when none is given.
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const locationId = scopeLocation(user, p.get("locationId"));
  const q = p.get("q")?.trim();
  const pg = paging(p);

  const where = {
    locationId,
    ...(p.get("low") === "1" && { quantity: { lte: LOW_STOCK_AT } }),
    ...(q && {
      variant: {
        OR: [
          { sku: { contains: q, mode: "insensitive" } },
          { color: { contains: q, mode: "insensitive" } },
          { product: { name: { contains: q, mode: "insensitive" } } },
        ],
      },
    }),
  } satisfies Prisma.StockWhereInput;

  const [total, rows] = await Promise.all([
    prisma.stock.count({ where }),
    prisma.stock.findMany({
      where,
      include: { location: { select: { name: true } }, variant: { include: { product: { select: { name: true, category: true } } } } },
      // Location name + SKU are both unique, so the order is stable and rows never shift between pages.
      orderBy: [{ location: { name: "asc" } }, { variant: { sku: "asc" } }],
      skip: pg.skip,
      take: pg.take,
    }),
  ]);

  return Response.json({
    lowStockAt: LOW_STOCK_AT,
    ...pageInfo(pg, total),
    rows: rows.map((r) => ({
      locationId: r.locationId,
      location: r.location.name,
      variantId: r.variantId,
      sku: r.variant.sku,
      product: r.variant.product.name,
      category: r.variant.product.category,
      size: r.variant.size,
      color: r.variant.color,
      price: r.variant.price,
      quantity: r.quantity,
    })),
  });
});
