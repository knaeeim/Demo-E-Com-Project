/** ৳ 1,23,450 (Bangladeshi digit grouping, no decimals unless there are paisa). */
export function taka(v: string | number | null | undefined) {
  const n = Number(v ?? 0);
  return `৳ ${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** 18 Dec 2026, 7:05 pm (Dhaka time) */
export const dateTime = (v: string | Date) =>
  new Date(v).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

export const dateOnly = (v: string | Date) =>
  new Date(v).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" });
