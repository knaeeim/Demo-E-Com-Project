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

const DHAKA_OFFSET = 6 * 60 * 60 * 1000;

/** Today's date in Dhaka as YYYY-MM-DD. */
export const dhakaToday = (now = new Date()) => new Date(now.getTime() + DHAKA_OFFSET).toISOString().slice(0, 10);

/** [start, end) of a Dhaka calendar day as UTC instants. */
export function dhakaDay(date: string) {
  const start = new Date(`${date}T00:00:00+06:00`);
  return { gte: start, lt: new Date(start.getTime() + 86_400_000) };
}
