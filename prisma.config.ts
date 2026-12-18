// Prisma 7 CLI settings. Prisma no longer reads env files itself, so load .env.local here (same file Next.js uses).
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.ts",
  },
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
