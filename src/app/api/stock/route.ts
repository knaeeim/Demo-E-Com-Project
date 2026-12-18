import type { NextRequest } from "next/server";
import { scopeLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";
import { LOW_STOCK_AT } from "@/lib/stock";

// GET /api/stock?locationId=&q=&low=1
// Manager: always their own location. Owner: one location, or every location when none is given.
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const locationId = scopeLocation(user, p.get("locationId"));
  const q = p.get("q")?.trim();

  const rows = await prisma.stock.findMany({
    where: {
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
    },
    include: { location: { select: { name: true } }, variant: { include: { product: { select: { name: true, category: true } } } } },
    orderBy: [{ location: { name: "asc" } }, { variant: { sku: "asc" } }],
  });

  return Response.json({
    lowStockAt: LOW_STOCK_AT,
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
