import { ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";

/** Throw this from any API code to answer with that status and message. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Wraps a route handler so every error becomes a JSON response with the right status (no stack traces leak). */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      if (e instanceof ZodError) {
        // The first problem in words ("price: must be a multiple of 0.01"), so screens can show it as is.
        const i = e.issues[0];
        return Response.json({ error: i ? `${i.path.join(".") || "input"}: ${i.message}` : "Invalid input", issues: e.issues }, { status: 400 });
      }
      if (e instanceof SyntaxError) return Response.json({ error: "Body must be valid JSON" }, { status: 400 });
      // Unique constraint (e.g. duplicate SKU) and foreign key (e.g. unknown variantId) errors from Prisma.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return Response.json({ error: "Already exists" }, { status: 409 });
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") return Response.json({ error: "Unknown reference (check the ids)" }, { status: 400 });
      console.error(e);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}
