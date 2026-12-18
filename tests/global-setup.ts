import { execSync } from "node:child_process";

// Bring the test database's tables up to date before any test runs.
export default function setup() {
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL }, stdio: "pipe" });
}
