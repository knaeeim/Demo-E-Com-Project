import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { returnDeadline } from "@/lib/return-policy";
import { purchasedAt, refundable, saleInclude } from "@/lib/sales";

// GET /api/sales/:id  — id is the sale id or the receipt number printed for the customer.
export const GET = route(async (_req: NextRequest, ctx: RouteContext<"/api/sales/[id]">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const sale = await prisma.sale.findUnique({
    where: /^\d{1,9}$/.test(id) ? { receiptNo: Number(id) } : { id },
    include: saleInclude,
  });
  // Another outlet's sale looks the same as a missing one to a manager: don't confirm it exists.
  if (!sale || (user.role === "MANAGER" && sale.locationId !== user.locationId)) throw new HttpError(404, "Sale not found");
  const [bought, left] = await Promise.all([purchasedAt(prisma, sale), refundable(prisma, sale)]);
  return Response.json({ sale: { ...sale, returnBy: returnDeadline(bought), refundable: left } });
});
