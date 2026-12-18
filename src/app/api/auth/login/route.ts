import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { z } from "zod";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { assertLoginAllowed, clientIp, recordLogin } from "@/lib/rate-limit";

const body = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(200),
});

// Compared against when the email is unknown, so the response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export const POST = route(async (req: Request) => {
  const { email, password } = body.parse(await req.json());
  const ip = clientIp(req);
  await assertLoginAllowed(email, ip); // before bcrypt: blocked attempts cost no CPU and aren't checked at all
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  await recordLogin(email, ip, Boolean(user && ok));
  if (!user || !ok) throw new HttpError(401, "Wrong email or password");

  (await cookies()).set(SESSION_COOKIE, await signSession(user.id), {
    httpOnly: true, // JavaScript in the page can't read it (XSS can't steal the session)
    sameSite: "lax", // not sent on cross-site POSTs (CSRF protection)
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_SECONDS,
    path: "/",
  });
  return Response.json({ user: { id: user.id, name: user.name, role: user.role, locationId: user.locationId } });
});
