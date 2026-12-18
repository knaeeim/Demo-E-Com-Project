import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { route } from "@/lib/http";

// Names and types of all locations aren't sensitive; managers need them e.g. to pick a transfer destination.
export const GET = route(async () => {
  await requireUser();
  const locations = await prisma.location.findMany({ orderBy: [{ type: "desc" }, { name: "asc" }] });
  return Response.json({ locations });
});
