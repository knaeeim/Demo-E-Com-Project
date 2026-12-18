import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { route } from "@/lib/http";
import { receiveTransfer } from "@/lib/transfers";

const body = z.object({
  note: z.string().trim().max(500).optional(),
  items: z.array(z.object({ variantId: z.string().min(1), quantityReceived: z.number().int().min(0).max(10_000) })).min(1).max(200),
});

export const POST = route(async (req: NextRequest, ctx: RouteContext<"/api/transfers/[id]/receive">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const transfer = await receiveTransfer(user, id, body.parse(await req.json()));
  return Response.json({ transfer });
});
