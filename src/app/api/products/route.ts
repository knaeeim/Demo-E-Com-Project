import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { requireOwner } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { pageInfo, paging } from "@/lib/paging";

// GET /api/products?q=&page=   Catalogue (no quantities), paginated by product.
export const GET = route(async (req: NextRequest) => {
  await requireUser();
  const p = req.nextUrl.searchParams;
  const pg = paging(p, 20);
  const q = p.get("q")?.trim();
  const where: Prisma.ProductWhereInput = q
    ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { category: { contains: q, mode: "insensitive" } }, { variants: { some: { sku: { contains: q, mode: "insensitive" } } } }] }
    : {};
  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({ where, include: { variants: { orderBy: [{ color: "asc" }, { id: "asc" }] } }, orderBy: { name: "asc" }, skip: pg.skip, take: pg.take }),
  ]);
  return Response.json({ ...pageInfo(pg, total), products });
});

const body = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().min(2).max(50),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, "2–6 letters/digits, used as SKU prefix"),
  price: z.number().positive().max(1_000_000).multipleOf(0.01),
  // Each needs a letter or digit, since that part goes into the SKU.
  sizes: z.array(z.string().trim().min(1).max(10).regex(/[A-Za-z0-9]/, "Sizes need a letter or digit")).min(1).max(20),
  colors: z.array(z.string().trim().min(1).max(30).regex(/[A-Za-z0-9]/, "Colours need a letter or digit")).min(1).max(20),
});

// Owner adds a product; one variant per size × colour. Every location gets a stock row at 0, so later
// stock updates always find their row.
export const POST = route(async (req: Request) => {
  requireOwner(await requireUser());
  const b = body.parse(await req.json());
  const locations = await prisma.location.findMany({ select: { id: true } });

  // SKUs are built from the code, the first 3 letters of the colour and the size, so two colours can clash
  // (Grey / Green → GRE). Say which one, instead of a bare "already exists".
  const part = (s: string) => s.replace(/\W/g, "").toUpperCase();
  const sizes = b.sizes.filter((s, i) => b.sizes.findIndex((x) => part(x) === part(s)) === i);
  const colors = b.colors.filter((c, i) => b.colors.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i);
  const skus = colors.flatMap((color) => sizes.map((size) => ({ size, color, sku: `${b.code}-${part(color).slice(0, 3)}-${part(size)}` })));
  const clash = skus.find((x, i) => skus.findIndex((y) => y.sku === x.sku) !== i);
  if (clash) throw new HttpError(400, `Two colours would get the same SKU ${clash.sku}; rename one of them`);
  const taken = await prisma.variant.findFirst({ where: { sku: { in: skus.map((x) => x.sku) } }, select: { sku: true } });
  if (taken) throw new HttpError(409, `SKU ${taken.sku} is already used; pick another code`);

  const product = await prisma.$transaction(async (tx) => {
    const product = await tx.product.create({ data: { name: b.name, category: b.category } });
    for (const { sku, size, color } of skus) {
      const v = await tx.variant.create({ data: { productId: product.id, sku, size, color, price: b.price } });
      await tx.stock.createMany({ data: locations.map((l) => ({ locationId: l.id, variantId: v.id, quantity: 0 })) });
    }
    return tx.product.findUniqueOrThrow({ where: { id: product.id }, include: { variants: true } });
  });
  return Response.json({ product }, { status: 201 });
});
