import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { assertLoginAllowed, MAX_FAILS_PER_EMAIL, MAX_FAILS_PER_IP, recordLogin, WINDOW_MS } from "@/lib/rate-limit";

const fail = (email: string, ip: string, n: number) => Promise.all(Array.from({ length: n }, () => recordLogin(email, ip, false)));

beforeEach(() => prisma.loginAttempt.deleteMany());

describe("login rate limit", () => {
  it("blocks an email after 5 failures, other emails unaffected", async () => {
    await fail("a@x.test", "1.1.1.1", MAX_FAILS_PER_EMAIL - 1);
    await expect(assertLoginAllowed("a@x.test", "1.1.1.1")).resolves.toBeUndefined();
    await fail("a@x.test", "1.1.1.1", 1);
    await expect(assertLoginAllowed("a@x.test", "2.2.2.2")).rejects.toMatchObject({ status: 429 }); // other IP too
    await expect(assertLoginAllowed("b@x.test", "3.3.3.3")).resolves.toBeUndefined();
  });

  it("blocks an IP trying many accounts", async () => {
    for (let i = 0; i < MAX_FAILS_PER_IP; i++) await recordLogin(`user${i}@x.test`, "9.9.9.9", false);
    await expect(assertLoginAllowed("new@x.test", "9.9.9.9")).rejects.toMatchObject({ status: 429 });
  });

  it("a successful login resets the per-email count", async () => {
    await fail("a@x.test", "1.1.1.1", 4);
    await new Promise((r) => setTimeout(r, 5)); // distinct timestamps
    await recordLogin("a@x.test", "1.1.1.1", true);
    await fail("a@x.test", "1.1.1.1", 4);
    await expect(assertLoginAllowed("a@x.test", "1.1.1.1")).resolves.toBeUndefined();
  });

  it("old failures expire after the window", async () => {
    const old = new Date(Date.now() - WINDOW_MS - 1000);
    await prisma.loginAttempt.createMany({ data: Array.from({ length: 10 }, () => ({ email: "a@x.test", ip: "1.1.1.1", success: false, createdAt: old })) });
    await expect(assertLoginAllowed("a@x.test", "1.1.1.1")).resolves.toBeUndefined();
  });
});
