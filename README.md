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

_(added with the seed data)_

## Decisions

_(filled in as the features land)_
