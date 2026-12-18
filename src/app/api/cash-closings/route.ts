import type { NextRequest } from "next/server";
import { z } from "zod";
import { scopeLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { closeDay } from "@/lib/cash";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";
import { pageInfo, paging } from "@/lib/paging";

const money = z.number().min(0).max(100_000_000).multipleOf(0.01);
const body = z.object({
  locationId: z.string().optional(), // owner must name the outlet; a manager closes their own
  date: z.iso.date().optional(), // default: today (Dhaka)
  openingFloat: money.default(0),
  countedCash: money,
  note: z.string().trim().max(500).optional(),
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const result = await closeDay(user, body.parse(await req.json()));
  return Response.json(result, { status: 201 });
});

const day = z.iso.date().optional();

// GET /api/cash-closings?locationId=&from=&to=&page=   (newest day first)
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const pg = paging(p);
  const from = day.parse(p.get("from") ?? undefined);
  const to = day.parse(p.get("to") ?? undefined);
  const where = {
    locationId: scopeLocation(user, p.get("locationId")),
    businessDate: { ...(from && { gte: new Date(`${from}T00:00:00Z`) }), ...(to && { lte: new Date(`${to}T00:00:00Z`) }) },
  };
  const [total, closings] = await Promise.all([
    prisma.cashClosing.count({ where }),
    prisma.cashClosing.findMany({
      where,
      include: { location: { select: { name: true } }, closedBy: { select: { name: true } } },
      orderBy: [{ businessDate: "desc" }, { location: { name: "asc" } }],
      skip: pg.skip,
      take: pg.take,
    }),
  ]);
  return Response.json({ ...pageInfo(pg, total), closings });
});
