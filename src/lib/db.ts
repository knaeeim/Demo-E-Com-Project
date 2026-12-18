import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

export function createPrisma(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

// One client per server process (Next dev hot-reload would otherwise open a new pool on every change).
const g = globalThis as unknown as { prisma?: ReturnType<typeof createPrisma> };
export const prisma = g.prisma ?? createPrisma();
g.prisma = prisma;

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
