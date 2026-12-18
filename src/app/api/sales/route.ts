import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireLocation, scopeLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";
import { pageInfo, paging } from "@/lib/paging";
import { createSale, saleInclude } from "@/lib/sales";

const body = z.object({
  locationId: z.string().optional(), // the owner must name the outlet; managers sell at their own
  paymentMethod: z.enum(["CASH", "CARD", "MOBILE"]),
  items: z
    .array(z.object({ variantId: z.string().min(1), quantity: z.number().int().positive().max(1000) }))
    .min(1)
    .max(100),
  requestId: z.string().min(8).max(100).optional(),
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const b = body.parse(await req.json());
  const sale = await createSale({ ...b, locationId: requireLocation(user, b.locationId), userId: user.id });
  return Response.json({ sale }, { status: 201 });
});

// GET /api/sales?locationId=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=&pageSize=   (newest first)
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const pg = paging(p);
  const day = z.iso.date().optional();
  const from = day.parse(p.get("from") ?? undefined);
  const to = day.parse(p.get("to") ?? undefined);
  const where = {
    locationId: scopeLocation(user, p.get("locationId")),
    createdAt: {
      ...(from && { gte: new Date(`${from}T00:00:00+06:00`) }), // dates are Dhaka days
      ...(to && { lt: new Date(new Date(`${to}T00:00:00+06:00`).getTime() + 86_400_000) }),
    },
  };
  const [total, sales] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({ where, include: saleInclude, orderBy: { receiptNo: "desc" }, skip: pg.skip, take: pg.take }),
  ]);
  return Response.json({ ...pageInfo(pg, total), sales });
});
