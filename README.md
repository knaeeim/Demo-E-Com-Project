# Retail Operations System

Web app for a clothing brand with 3 outlets in Dhaka and 1 warehouse: stock per size/colour and location,
warehouse → outlet transfers (with stock in transit and shortages), sales, 7‑day returns/exchanges,
role-based access (owner / outlet manager) and end-of-day cash reconciliation.

**Stack:** Next.js 16 (App Router, UI + API route handlers) · TypeScript · PostgreSQL · Prisma 7 · Tailwind · zod · jose (JWT) · Vitest

## Setup

Requirements: Node 22+ and PostgreSQL 14+.

```bash
cp .env.example .env.local      # then edit DATABASE_URL / AUTH_SECRET
createdb retail_ops && createdb retail_ops_test
npm install
npm run db:migrate              # creates the tables
npm run db:seed                 # demo outlets, products, stock and users
npm run dev                     # http://localhost:3000
npm test                        # includes the concurrent-sales test
```

## Demo logins

All passwords: `password123`

| Role | Email | Sees |
|---|---|---|
| Owner | `owner@retail.test` | everything |
| Warehouse manager | `wh@retail.test` | Central Warehouse |
| Outlet manager | `dhanmondi@retail.test` | Dhanmondi Outlet |
| Outlet manager | `gulshan@retail.test` | Gulshan Outlet |
| Outlet manager | `uttara@retail.test` | Uttara Outlet |

## Decisions

### Data model
- **Product → Variant.** A variant is one size + colour of a product, with its own SKU and price. Stock, sales and
  transfers always point at a variant, never at a product.
- **`Stock(location, variant, quantity)`** is the one place that says how many are on hand. The database enforces
  `CHECK (quantity >= 0)`, so negative stock is impossible even if application code has a bug.
- **`StockMovement` ledger.** Every change to stock also writes a signed row (sale, return, transfer out/in/loss).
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

### Products and stock
- **New goods from suppliers enter only at the warehouse** (`POST /api/stock/receive`). Outlets get stock only
  through transfers, so every unit in an outlet can be traced back to a transfer.
- **Adding a product** (owner only) creates one variant per size × colour and a stock row of 0 at every location,
  so later stock updates always find their row.
- Every stock change goes through one helper (`src/lib/stock.ts`) that updates `Stock` **and** writes the ledger row
  in the same transaction: both happen or neither does.
- "Low stock" means 3 or fewer (`LOW_STOCK_AT`); one constant, easy to change or make per-product later.
