# Retail Operations System

Web app for a clothing brand with 3 outlets in Dhaka and 1 warehouse: stock per size/colour and location,
warehouse → outlet transfers (with stock in transit and shortages), sales, 7‑day returns/exchanges,
role-based access (owner / outlet manager) and end-of-day cash reconciliation.

**Stack:** Next.js 16 (App Router, UI + API route handlers) · TypeScript · PostgreSQL · Prisma 7 · Tailwind · zod · jose (JWT) · Vitest

## Setup

Requirements: Node 22.18+ (the seed script is TypeScript run directly by Node) and PostgreSQL 14+.

```bash
cp .env.example .env.local      # then edit DATABASE_URL / AUTH_SECRET
createdb retail_ops && createdb retail_ops_test
npm install                     # also generates the Prisma client
npx prisma migrate deploy       # creates the tables
npm run db:seed                 # demo locations, users, products, stock and two weeks of history
npm run dev                     # http://localhost:3000
```

Checks:

```bash
npm test                        # 46 tests against TEST_DATABASE_URL (wiped and reseeded on every run)
npm run typecheck
npm run lint
```

`npm run db:seed` can be re-run any time; it wipes the database and starts over. It reseeds user ids too, so
anyone signed in has to sign in again.

## Demo logins

All passwords: `password123`. The sign-in page has a button per account that fills these in.

| Role | Email | Sees |
|---|---|---|
| Owner (Nusrat Jahan) | `owner@retail.test` | everything |
| Warehouse manager (Rafiq Islam) | `wh@retail.test` | Central Warehouse: stock, goods-in, transfers |
| Outlet manager (Tanvir Ahmed) | `dhanmondi@retail.test` | Dhanmondi Outlet |
| Outlet manager (Sadia Karim) | `gulshan@retail.test` | Gulshan Outlet |
| Outlet manager (Imran Hossain) | `uttara@retail.test` | Uttara Outlet |

### Demo data

- 5 products in 36 size/colour variants; the warehouse is well stocked, outlets hold a few of each, and some
  outlet rows are 0 or low on purpose.
- The last 14 days have about 250 sales, a handful of returns and a cash closing per outlet per day. Two closings
  are off (Gulshan short ৳200, Uttara over ৳50) and Uttara never closed one day. One transfer to Gulshan arrived
  a piece short, and one to Uttara is still on the way.
- Today is left empty, so a sale made in the demo shows up on the dashboard straight away.

### A short walkthrough

1. **Dhanmondi:** sell two items on **New sale** and look at the receipt, which shows the return deadline. Open
   the receipt from **Sales** and do **Return or exchange**: swap one item for a dearer one and pay the difference.
2. **Warehouse:** **Send stock** to Gulshan.
3. **Gulshan:** open the transfer, count one piece fewer than was sent, and confirm with the shortage.
4. **Dhanmondi:** **Close the day**. Enter the counted cash first; expected cash and the difference appear only
   after closing. A sale after that is refused.
5. **Owner:** the **Dashboard** shows all of the above, along with the seeded history.

## Decisions

### Data model
- **Product → Variant.** A variant is one size + colour of a product, with its own SKU and price. Stock, sales and
  transfers always point at a variant, never at a product.
- **`Stock(location, variant, quantity)`** is the one place that says how many are on hand. The database enforces
  `CHECK (quantity >= 0)`, so negative stock is impossible even if application code has a bug.
- **`StockMovement` ledger.** Every change to stock also writes a signed row (opening, purchase, sale, return,
  transfer out/in).
  `SUM(change)` per location and variant always equals `Stock.quantity`, so any number can be explained and audited.
- **Roles as a DB rule too:** a CHECK makes every manager belong to exactly one location and the owner to none.

### Auth and role-based access
- **Login → httpOnly session cookie holding a signed JWT** (HS256, 12 h). `httpOnly` keeps it away from page
  JavaScript, `SameSite=Lax` stops it being sent on cross-site POSTs (CSRF).
- **The token holds only the user id.** Role and location are loaded from the DB on every request, so moving a
  manager to another outlet or removing them works immediately instead of after the token expires.
- **One rule for location access** (`src/lib/access.ts`): a manager is pinned to their own location; asking for
  another one is a `403`, never silently swapped. The owner can pick any location or see all. Every API goes through
  it, so the rule cannot be forgotten in one endpoint. The location always comes from the logged-in user, never
  trusted from the request body.
- Login gives the same error and roughly the same response time for an unknown email and a wrong password, so it
  doesn't reveal which emails exist.
- **Login rate limit, stored in Postgres** (`LoginAttempt`, `src/lib/rate-limit.ts`): 5 failures per email or 20 per
  IP in 15 minutes → `429`; a successful login resets the email count. Postgres instead of process memory so it
  survives restarts and works with several app instances without adding Redis; the table doubles as a login audit
  log. Trade-off: someone can lock a known email out for 15 minutes; for a 5-user internal tool that's better than
  unlimited password guessing. The IP comes from `X-Forwarded-For`, which only a trusted proxy should set; without
  one, the per-IP limit can be dodged, but the per-email limit still holds.

### Products and stock
- **New goods from suppliers enter only at the warehouse** (`POST /api/stock/receive`). Outlets get stock only
  through transfers, so every unit in an outlet can be traced back to a transfer.
- **Adding a product** (owner only) creates one variant per size × colour and a stock row of 0 at every location,
  so later stock updates always find their row. SKUs are built as `CODE-COL-SIZE`; clashes (Grey and Green both
  give `GRE`) or an SKU already in use are refused with the SKU named, before anything is written.
- Every stock change goes through one helper (`src/lib/stock.ts`) that updates `Stock` **and** writes the ledger row
  in the same transaction: both happen or neither does.
- "Low stock" means 3 or fewer (`LOW_STOCK_AT`); one constant, easy to change or make per-product later.

### Sales and "stock never goes negative"
- **One atomic statement per item:** `UPDATE stock SET quantity = quantity - n WHERE … AND quantity >= n`.
  The check and the write can't be split by another request. Postgres row-locks the stock row, so a second sale of
  the same item waits for the first (milliseconds), then re-checks against the new quantity. 0 rows updated →
  `409 Not enough stock`. The `CHECK (quantity >= 0)` is a second safety net.
- **Whole sale in one transaction:** if any item is short, nothing is sold and nothing is written.
- **No deadlocks:** items are merged and sorted by variant id before locking, so two multi-item sales always lock
  rows in the same order.
- **The screen can be stale, the database can't:** the POS shows stock as it was when loaded; the real check is the
  UPDATE above at the moment of the sale.
- **Prices come from the database**, never from the request, and are copied onto the sale item, so later price
  changes don't change old receipts or refunds.
- **Idempotent sales:** the POS sends a `requestId`; a double click or retried request returns the first sale
  instead of selling twice (unique constraint, so it holds even for two requests at the same instant). The same id
  from another outlet gets a `409`, never the other outlet's sale.
- **Only outlets sell.** A manager trying another outlet's receipt gets `404`, not `403`, so it doesn't reveal it exists.
- Proven by `tests/sales.test.ts` against a real Postgres: 20 parallel sales of the last 5 units → exactly 5 succeed.

### Transfers, stock in transit and shortages
- **Dispatch** takes the stock out of the source immediately (same atomic, never-negative removal as a sale), and
  the transfer is `IN_TRANSIT`. Goods on a truck are in **no** location's stock: the warehouse can't sell or resend
  them and the outlet can't sell them before they physically arrive.
- **Receive** is done by the destination (or the owner): they count every item and enter what actually arrived.
  Only that count is added to the outlet's stock. The sender can't confirm its own delivery.
- **Fewer arrived than were sent** → status `RECEIVED_WITH_SHORTAGE`; `quantitySent − quantityReceived` stays on
  each item as "missing in transit", with the receiver's note. I don't auto-adjust or blame anyone: the owner sees
  every shortage (units and value) on the dashboard and follows up. Missing units are deliberately **not** put back
  into any stock, because nobody can sell them.
- **More arrived than were sent** is rejected (DB CHECK too): that's a counting or packing error to sort out, not
  stock to silently accept.
- **Received only once:** the status change is a conditional `UPDATE … WHERE status = 'IN_TRANSIT'`, so two people
  confirming at the same moment can't add the stock twice.
- The ledger has `TRANSFER_OUT` at the source and `TRANSFER_IN` (arrived quantity) at the destination, so the
  "ledger sum = stock" rule still holds per location; the missing units are visible on the transfer itself.
- Any location can send to any other (outlet → warehouse returns, outlet → outlet rebalancing), not only
  warehouse → outlet; the same rules apply.

### Returns and exchanges (7 days)
- **"Within 7 days" = through the end of the 7th calendar day (Dhaka time) after the purchase day.** Bought any
  time on 1 Dec → returnable until 8 Dec 23:59. That's what a shop and a customer mean, and it's easy to check
  against the date on the receipt (stricter "168 hours" would make a 9 pm sale expire at 9 pm a week later).
- **Only at the outlet that made the sale**, so the refund comes from the same till and the goods go back into
  the stock they came from. Another outlet's manager can't even look up the receipt.
- **Refund = the price actually paid** (copied onto the sale item), not today's price.
- **Refunds go back the way the customer paid** (card sale → card refund). Otherwise a card purchase could be
  turned into cash from the till.
- **Returned goods go back into sellable stock.** Assumption: returns are in sellable condition; damaged items
  would need a separate "damaged" stock bucket (see below).
- **Can't return more than was bought**, across any number of returns. The sale row is locked (`SELECT … FOR UPDATE`)
  during a return, so two returns of one receipt at the same moment run one after the other.
- **Exchange = return + new sale in one transaction.** The returned value is used as credit on the new sale
  (`Sale.creditApplied`): same price → no money moves; dearer → the customer pays only the difference; cheaper →
  the rest is refunded. If an exchange item is out of stock, nothing happens at all (no half-done exchange).
- **An exchange receipt keeps the original purchase date** for the 7 days, so swapping again and again can't
  stretch the window.
- **Money back only up to what was paid on that receipt.** On an exchange receipt part of the total was paid with
  credit from an earlier return, which was already settled the way that sale was paid. Refunding it again (in cash
  against a card purchase, say) would pay it out twice. Those items can still be exchanged for others.
- This split (`Return.value` for goods, `Return.refundAmount` + `Sale.total − creditApplied` for money) is what
  lets the end-of-day report count cash correctly.

### End-of-day sales and cash
- **Expected cash = opening float + cash taken − cash refunded** that Dhaka day. "Cash taken" is what customers
  actually paid in cash (`Sale.total − creditApplied`), so an exchange only counts the difference that changed
  hands. Card and bKash/Nagad are shown per method but aren't in the drawer.
- The manager enters the opening float and the counted cash; `difference = counted − expected` (negative = short).
- **Blind count:** a manager sees the expected amount only after submitting their count, so the count can't be
  nudged to match. The owner can see the live numbers any time. It's a nudge, not a secret: the manager could still
  add up the day's cash sales from the Sales list.
- **A closed day is final:** one closing per outlet per day (unique), and after it no sale or return is accepted at
  that outlet that day. Otherwise a late sale would silently make the closing wrong.
- **No sale slips through while closing:** every sale/return takes a shared lock on its outlet row
  (`FOR SHARE`, so sales don't block each other); the closing takes an exclusive lock (`FOR UPDATE`) on the same
  row. The closing waits for in-flight sales and holds new ones back while it counts, so each sale is either in
  the closing's numbers or refused with 409. Tested with sales and a closing fired at the same moment.
- Lock order is the same everywhere (outlet → sale → stock rows), so these locks can't deadlock each other.
- Numbers are stored as a snapshot on the closing (what the manager was held to), not recalculated later.

### Owner dashboard (`GET /api/dashboard?date=&days=7`, owner only)
What I think the owner looks at every day, in one request:
1. **Today per outlet:** sales count, gross, returns, net, money in/out per payment method, and whether the cash
   was closed and by how much it was off.
2. **Net sales trend** per outlet for the last N days (1–90), every day filled in (0 on days without sales).
3. **Cash problems:** closings that didn't match, and past days with sales that were never closed at all.
4. **Transfers:** what's on the road now (units, value, days on the way) and what went missing in transit in
   the period (units, value, receiver's note).
5. **Stock:** out-of-stock / low counts per outlet, the 50 worst items with how many the warehouse has to send,
   and stock value per location.
6. **Best sellers** in the period, net of returns.
- Aggregation is done in SQL (`GROUP BY`, `COUNT … FILTER`), not by loading rows into the app, so it stays fast as
  data grows; independent queries run in parallel. Values are at selling price (there is no cost price in the brief).

### Assumptions
- One currency (taka), prices include VAT, no discounts or promotions. Discounts are the first thing a real shop
  would ask for (see below).
- A price belongs to the variant, so every size and colour can have its own price.
- "Today" and every date is the Dhaka calendar day (UTC+6, no daylight saving), whatever the server's timezone.
- One cash drawer per outlet, counted once a day by the outlet manager.
- Payments are cash, card or bKash/Nagad, and one sale is paid one way (no split payments).
- Returned goods are sellable again.
- The owner works across all outlets and can do anything a manager can, at any location.

### Lists and pagination
Every list endpoint (stock, sales, transfers, returns, closings, products) is paginated with `page` and `pageSize`
(capped at 200) and returns `total` and `pages`. The data is small now, but sales grow every day and an
unpaginated list would get slower each month. Search and filters run in the database.

### Interface
- **One screen per job, named for it:** New sale, Sales, Returns, Stock, Transfers, Close the day, Dashboard,
  Products. The menu shows only what the role can use (the warehouse sees Transfers and Stock), and the API checks
  again on every request, so a hidden link is never the only protection.
- **The server is the source of truth.** Screens show stock as it was when loaded. When the server refuses (another
  counter sold the last piece, the day was closed) the screen shows the server's reason and refreshes what it shows.
  For example, the POS cart is cut down to what is really left.
- **The receipt is the one rich object:** paper-like, figures in monospace, with the receipt number and the last
  day for returns, which is what the customer needs later. It prints on its own (`window.print`).
- **Variants always look the same:** a colour dot, the size and the SKU. Staff think "black, L", not in SKUs.
- **Quiet design:** neutral greys, one accent colour (terracotta) for the main action, the selected day and links,
  and green/amber/red only for meaning (matched, low, short). Numbers use tabular figures so columns line up.
- **Dashboard chart:** net sales per day across outlets, with the chosen day in the accent and a per-outlet split
  on hover. Everything else on the dashboard is a list, because the owner reads them as to-do lists (cash to check,
  transfers to chase, stock to send).
- Plain client components that call the JSON API with `fetch`. Every action is a plain API call, so the same
  endpoints could serve a mobile app or a script.

### What I'd improve with more time
- **Discounts and promotions** (per item and per receipt, with a reason and limits per role). Real shops need these
  on day one.
- **A damaged / write-off stock bucket.** Today a return goes straight back into sellable stock. A return condition
  ("damaged") should move it to a separate, non-sellable quantity, and stock counts should be able to record losses
  with a reason (a new `ADJUSTMENT` movement).
- **Cost price** on goods-in, so the dashboard can show margin and stock value at cost, not only at selling price.
- **Correcting mistakes with an audit trail:** cancel an in-transit transfer, let the owner reopen or amend a
  closed day, void a sale. Each would be its own record (never an edit or delete), so the ledger stays honest.
- **Receipt numbers without gaps.** Receipt numbers come from a Postgres sequence, which doesn't roll back, so a
  failed sale leaves a gap (receipt 4 after 1). Fine for operations; an accountant or the tax office may want a
  gap-free series per outlet, generated inside the sale transaction.
- **Periodic stock counts** (stock-take per outlet) that compare counted vs system quantity and post the difference.
- **Reorder suggestions:** low stock is already shown next to the warehouse quantity; the next step is a
  one-click transfer that pre-fills from it, based on recent sales speed.
- **Split payments** (part cash, part card) and partial refunds to a different method with owner approval.
- **Users and passwords from the UI** (add a manager, reset a password, deactivate someone). Today they come from
  the seed.
- **Offline-tolerant POS** for when the outlet's internet drops. The `requestId` already makes replaying a queued
  sale safe; the missing part is the queue.
- **A better tablet layout** for the POS (the cart stays visible next to the product list), and end-to-end browser
  tests (Playwright) for the main flows. Today the logic is covered by API-level tests against a real Postgres,
  and the screens were checked by hand.
- **Operations:** structured request logs with the user and outlet, error tracking, database backups, and running
  it with `next start` behind HTTPS.
