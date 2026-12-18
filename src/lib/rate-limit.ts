import { prisma } from "./db";
import { HttpError } from "./http";

export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILS_PER_EMAIL = 5; // stops password guessing on one account
export const MAX_FAILS_PER_IP = 20; // stops one machine trying many accounts

/**
 * Throws 429 when there were too many failed logins in the last 15 minutes. Kept in Postgres (not process memory)
 * so it holds across server restarts and several app instances. A successful login resets the per-email count.
 * Two requests at the very same instant can both pass the check, so the limit can be overshot by a request or two;
 * fine for slowing down guessing.
 */
export async function assertLoginAllowed(email: string, ip: string) {
  const since = new Date(Date.now() - WINDOW_MS);
  const lastOk = await prisma.loginAttempt.findFirst({ where: { email, success: true, createdAt: { gte: since } }, orderBy: { createdAt: "desc" } });
  const [byEmail, byIp] = await Promise.all([
    prisma.loginAttempt.count({ where: { email, success: false, createdAt: { gt: lastOk?.createdAt ?? since } } }),
    prisma.loginAttempt.count({ where: { ip, success: false, createdAt: { gte: since } } }),
  ]);
  if (byEmail >= MAX_FAILS_PER_EMAIL || byIp >= MAX_FAILS_PER_IP) {
    throw new HttpError(429, "Too many failed attempts. Try again in 15 minutes.");
  }
}

export function recordLogin(email: string, ip: string, success: boolean) {
  return prisma.loginAttempt.create({ data: { email, ip, success } });
}

/** Client IP as reported by the reverse proxy (first x-forwarded-for entry). Only trustworthy behind a proxy that
 *  sets this header; without one a client could fake it, and the per-email limit still applies. */
export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}
