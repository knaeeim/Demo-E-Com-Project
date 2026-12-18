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
