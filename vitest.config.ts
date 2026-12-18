import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (!process.env.TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL (see .env.example)");

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    fileParallelism: false, // test files share one database
    // The app code reads DATABASE_URL, so point it at the throwaway test database.
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL },
    globalSetup: "./tests/global-setup.ts",
  },
});
