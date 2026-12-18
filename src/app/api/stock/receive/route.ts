import { z } from "zod";
import { requireLocation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { addStock } from "@/lib/stock";

const body = z.object({
  locationId: z.string().optional(), // owner must give it; a manager's own location is used otherwise
  items: z
    .array(z.object({ variantId: z.string().min(1), quantity: z.number().int().positive().max(10_000) }))
    .min(1)
    .max(200),
});

// New goods from a supplier. Only the warehouse receives from suppliers; outlets get stock through transfers,
// so every unit in an outlet can be traced back to a transfer.
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const b = body.parse(await req.json());
  const locationId = requireLocation(user, b.locationId);
  const location = await prisma.location.findUnique({ where: { id: locationId } });
  if (location?.type !== "WAREHOUSE") throw new HttpError(400, "Supplier goods can only be received at the warehouse");

  await prisma.$transaction(async (tx) => {
    for (const item of b.items) {
      await addStock(tx, { locationId, variantId: item.variantId, quantity: item.quantity, type: "PURCHASE", userId: user.id });
    }
  });
  return Response.json({ ok: true, received: b.items.reduce((n, i) => n + i.quantity, 0) }, { status: 201 });
});
