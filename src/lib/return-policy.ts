// Pure (no server imports) so the receipt in the browser shows the same deadline the server enforces.

const DAY = 86_400_000;
export const DHAKA_OFFSET = 6 * 60 * 60 * 1000; // UTC+6, no daylight saving
export const RETURN_DAYS = 7;

/**
 * Last moment a sale can be returned: the end of the 7th calendar day (Dhaka time) after the purchase day.
 * Bought any time on 1 Dec → returnable until 8 Dec 23:59:59. Calendar days are what a shop and a customer mean by
 * "within 7 days" and are easy to check against the date on the receipt.
 */
export function returnDeadline(soldAt: Date) {
  const startOfDhakaDay = Math.floor((soldAt.getTime() + DHAKA_OFFSET) / DAY) * DAY - DHAKA_OFFSET;
  return new Date(startOfDhakaDay + (RETURN_DAYS + 1) * DAY - 1);
}
