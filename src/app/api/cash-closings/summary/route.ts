import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { daySummary } from "@/lib/cash";
import { dhakaToday } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { HttpError, route } from "@/lib/http";

// GET /api/cash-closings/summary?locationId=&date=YYYY-MM-DD
// One outlet's day: sales, returns, money in/out per payment method, and the closing if done.
// Blind count: a manager sees the expected cash only after submitting their count for that day.
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const p = req.nextUrl.searchParams;
  const locationId = requireLocation(user, p.get("locationId"));
  const date = z.iso.date().parse(p.get("date") ?? dhakaToday());
  const closing = await prisma.cashClosing.findUnique({
    where: { locationId_businessDate: { locationId, businessDate: new Date(`${date}T00:00:00Z`) } },
    include: { closedBy: { select: { name: true } } },
  });
  if (user.role === "MANAGER" && !closing) throw new HttpError(403, "Count the drawer and close the day first (blind count)");
  return Response.json({ summary: await daySummary(prisma, locationId, date), closing });
});
