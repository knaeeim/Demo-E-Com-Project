import { z } from "zod";

const day = z.iso.date().optional();

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD as whole Dhaka days (UTC+6) → a createdAt filter. Both optional. */
export function dhakaDayRange(params: URLSearchParams) {
  const from = day.parse(params.get("from") ?? undefined);
  const to = day.parse(params.get("to") ?? undefined);
  return {
    ...(from && { gte: new Date(`${from}T00:00:00+06:00`) }),
    ...(to && { lt: new Date(new Date(`${to}T00:00:00+06:00`).getTime() + 86_400_000) }),
  };
}
