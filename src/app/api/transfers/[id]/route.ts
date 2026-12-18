import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { canSee, transferInclude, withTotals } from "@/lib/transfers";

export const GET = route(async (_req: NextRequest, ctx: RouteContext<"/api/transfers/[id]">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const t = await prisma.transfer.findUnique({ where: { id }, include: transferInclude });
  if (!t || !canSee(user, t)) throw new HttpError(404, "Transfer not found");
  return Response.json({ transfer: withTotals(t) });
});
