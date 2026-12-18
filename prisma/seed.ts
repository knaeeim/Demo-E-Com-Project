// Demo data: 1 warehouse + 3 Dhaka outlets, an owner and one manager per location, products in sizes/colours,
// and opening stock. Wipes the database first, so it can be re-run any time (also used by the tests).
// Run with `npm run db:seed` (plain node runs the TypeScript directly).
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";

export const DEMO_PASSWORD = "password123";

const LOCATIONS = [
  { key: "wh", name: "Central Warehouse", type: "WAREHOUSE", address: "Tejgaon I/A, Dhaka", manager: "Rafiq Islam" },
  { key: "dhanmondi", name: "Dhanmondi Outlet", type: "OUTLET", address: "Road 27, Dhanmondi, Dhaka", manager: "Tanvir Ahmed" },
  { key: "gulshan", name: "Gulshan Outlet", type: "OUTLET", address: "Gulshan Avenue, Dhaka", manager: "Sadia Karim" },
  { key: "uttara", name: "Uttara Outlet", type: "OUTLET", address: "Sector 7, Uttara, Dhaka", manager: "Imran Hossain" },
] as const;

const PRODUCTS = [
  { code: "TS", name: "Basic Cotton T-Shirt", category: "T-Shirt", price: 450, sizes: ["S", "M", "L", "XL"], colors: ["Black", "White", "Navy"] },
  { code: "PL", name: "Classic Polo Shirt", category: "Polo", price: 950, sizes: ["M", "L", "XL"], colors: ["Maroon", "Olive"] },
  { code: "JN", name: "Slim Fit Denim Jeans", category: "Jeans", price: 1850, sizes: ["30", "32", "34", "36"], colors: ["Blue", "Black"] },
  { code: "PJ", name: "Eid Cotton Panjabi", category: "Panjabi", price: 2450, sizes: ["M", "L", "XL"], colors: ["Off-White", "Sky Blue"] },
  { code: "HD", name: "Fleece Hoodie", category: "Hoodie", price: 1650, sizes: ["M", "L"], colors: ["Grey", "Black"] },
];

export async function seed(prisma: PrismaClient) {
  // Children first (foreign keys are RESTRICT). TRUNCATE ... CASCADE also clears tables added in later steps.
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);

  const loc: Record<string, string> = {};
  for (const l of LOCATIONS) {
    loc[l.key] = (await prisma.location.create({ data: { name: l.name, type: l.type, address: l.address } })).id;
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  await prisma.user.create({ data: { name: "Nusrat Jahan", email: "owner@retail.test", passwordHash, role: "OWNER" } });
  for (const l of LOCATIONS) {
    await prisma.user.create({
      data: { name: l.manager, email: `${l.key}@retail.test`, passwordHash, role: "MANAGER", locationId: loc[l.key] },
    });
  }

  // Opening stock: plenty in the warehouse, a handful per outlet. Deterministic numbers (no Math.random) so
  // the demo is the same every time; a few outlet rows are 0 or 1 to show low / out-of-stock states.
  let i = 0;
  for (const p of PRODUCTS) {
    const product = await prisma.product.create({ data: { name: p.name, category: p.category } });
    for (const size of p.sizes) {
      for (const color of p.colors) {
        const variant = await prisma.variant.create({
          data: { productId: product.id, sku: `${p.code}-${color.replace(/\W/g, "").slice(0, 3).toUpperCase()}-${size}`, size, color, price: p.price },
        });
        const qty: Record<string, number> = { wh: 40 + (i % 5) * 10, dhanmondi: i % 7, gulshan: (i * 3) % 6, uttara: (i + 2) % 5 };
        i++;
        for (const l of LOCATIONS) {
          const quantity = qty[l.key];
          await prisma.stock.create({ data: { locationId: loc[l.key], variantId: variant.id, quantity } });
          if (quantity > 0) {
            await prisma.stockMovement.create({ data: { locationId: loc[l.key], variantId: variant.id, change: quantity, type: "OPENING" } });
          }
        }
      }
    }
  }
}

if (import.meta.main) {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  await seed(prisma);
  console.log(`Seeded. Logins: owner@retail.test, wh@, dhanmondi@, gulshan@, uttara@retail.test — password "${DEMO_PASSWORD}"`);
  await prisma.$disconnect();
}
