import type { NextRequest } from "next/server";
import { z } from "zod";
import { scopeLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { dhakaDayRange } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";
import { pageInfo, paging } from "@/lib/paging";
import { createReturn, returnInclude } from "@/lib/returns";

const items = z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().positive().max(1000) })).max(100);
const body = z.object({
  saleId: z.string().min(1),
  items: items.min(1),
  exchangeItems: items.optional(),
  paymentMethod: z.enum(["CASH", "CARD", "MOBILE"]).optional(),
  reason: z.string().trim().max(500).optional(),
});

// The outlet comes from the original sale (and must be the manager's own), never from the request.
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const ret = await createReturn(user, body.parse(await req.json()));
  return Response.json({ return: ret }, { status: 201 });
});

// GET /api/returns?locationId=&from=&to=&page=
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const pg = paging(p);
  const where = { locationId: scopeLocation(user, p.get("locationId")), createdAt: dhakaDayRange(p) };
  const [total, returns] = await Promise.all([
    prisma.return.count({ where }),
    prisma.return.findMany({ where, include: returnInclude, orderBy: { returnNo: "desc" }, skip: pg.skip, take: pg.take }),
  ]);
  return Response.json({ ...pageInfo(pg, total), returns });
});
