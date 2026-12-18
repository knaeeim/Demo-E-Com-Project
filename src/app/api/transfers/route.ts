import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { scopeLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";
import { pageInfo, paging } from "@/lib/paging";
import { createTransfer, transferInclude, withTotals } from "@/lib/transfers";

const body = z.object({
  fromLocationId: z.string().optional(), // owner must name it; a manager sends from their own location
  toLocationId: z.string().min(1),
  note: z.string().trim().max(500).optional(),
  items: z
    .array(z.object({ variantId: z.string().min(1), quantity: z.number().int().positive().max(10_000) }))
    .min(1)
    .max(200),
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const transfer = await createTransfer(user, body.parse(await req.json()));
  return Response.json({ transfer }, { status: 201 });
});

const status = z.enum(["IN_TRANSIT", "RECEIVED", "RECEIVED_WITH_SHORTAGE"]).optional();

// GET /api/transfers?status=IN_TRANSIT&locationId=&page=   (transfers leaving or arriving at the location)
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const pg = paging(p);
  const locationId = scopeLocation(user, p.get("locationId"));
  const where: Prisma.TransferWhereInput = {
    status: status.parse(p.get("status") ?? undefined),
    ...(locationId && { OR: [{ fromLocationId: locationId }, { toLocationId: locationId }] }),
  };
  const [total, transfers] = await Promise.all([
    prisma.transfer.count({ where }),
    prisma.transfer.findMany({ where, include: transferInclude, orderBy: { transferNo: "desc" }, skip: pg.skip, take: pg.take }),
  ]);
  return Response.json({ ...pageInfo(pg, total), transfers: transfers.map(withTotals) });
});
