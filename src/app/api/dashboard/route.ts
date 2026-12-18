import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireOwner } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard";
import { dhakaToday } from "@/lib/dates";
import { route } from "@/lib/http";

const query = z.object({
  date: z.iso.date().default(() => dhakaToday()),
  days: z.coerce.number().int().min(1).max(90).default(7),
});

// GET /api/dashboard?date=YYYY-MM-DD&days=7   (owner only)
export const GET = route(async (req: NextRequest) => {
  requireOwner(await requireUser());
  const p = req.nextUrl.searchParams;
  const { date, days } = query.parse({ date: p.get("date") ?? undefined, days: p.get("days") ?? undefined });
  return Response.json(await getDashboard(date, days));
});
