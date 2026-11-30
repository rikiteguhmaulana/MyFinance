# MyFinance — Technical Documentation v1.0

**Product:** Personal Financial Management System  
**Version:** 1.0  
**Status:** Baseline specification for implementation  
**Primary user:** One personal account in v1.0  
**Future direction:** Family/multi-user support without redesigning ownership boundaries

## Purpose

This repository documentation is the source of truth for Antigravity and developers implementing MyFinance. Requirements, database rules, financial calculations, and acceptance criteria must be followed unless a change is explicitly approved and documented.

## Product decisions

| Area | Decision |
|---|---|
| Platform | Responsive Progressive Web App (PWA) |
| Frontend | React + Vite + TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth: email/password and Google OAuth |
| Data entry | Manual transactions in v1.0 |
| Notifications | In-app/dashboard reminders only |
| Offline transaction entry | Out of scope for v1.0 |
| Appearance | Light, dark, and system theme |
| Deployment | Cloudflare Pages |
| Source control | GitHub |
| Currency | IDR (Indonesian Rupiah) |
| Default timezone | Asia/Jakarta |
| User model | Single-user experience; every record is still scoped by `user_id` |

## Documentation map

- `SRS.md` — product scope, functional and non-functional requirements.
- `DATABASE_SCHEMA.md` — logical schema, relationships, constraints, indexes, RLS expectations.
- `BUSINESS_RULES.md` — authoritative rules for balances, transfers, bills, debts, budgets, and reports.
- `ACCEPTANCE_CRITERIA.md` — testable conditions for feature completion.
- `IMPLEMENTATION_ROADMAP.md` — phased implementation plan, quality gates, and Antigravity instructions.
- `ANTIGRAVITY_MASTER_PROMPT.md` — copy-ready project instruction for Antigravity.

## Source-of-truth hierarchy

If documents appear to conflict, use this order and resolve the conflict before coding:

1. `BUSINESS_RULES.md` for financial calculations and transaction semantics.
2. `DATABASE_SCHEMA.md` for data integrity and persistence.
3. `SRS.md` for product behavior and scope.
4. `ACCEPTANCE_CRITERIA.md` for test outcomes.
5. `IMPLEMENTATION_ROADMAP.md` for delivery sequence.

Do not silently choose an interpretation. Record any approved change in a decision log and update all affected documents.

## Important implementation principles

1. No fabricated financial data. Demo fixtures may only exist in isolated development/test environments and must be clearly labelled.
2. The database is the source of truth. UI totals must be derived from persisted records or trusted database queries.
3. Financial operations that change multiple records must be atomic database operations (PostgreSQL transactions/RPC).
4. Use integer minor units or `NUMERIC(18,2)` consistently. For IDR v1.0, inputs are whole Rupiah; reject fractions unless product requirements are changed.
5. Never expose Supabase `service_role` secrets in browser code.
6. Enable and test Row Level Security (RLS) on every user-owned table.
7. Do not delete historical financial records as a side effect of archiving an account or category.
8. Do not claim a feature is complete until its acceptance criteria and tests pass.
9. Do not implement bank API integrations, automatic bank scraping, WhatsApp notifications, or offline write synchronization in v1.0.
10. Preserve existing working functionality when modifying a module.

## Getting started

1. Create a GitHub repository.
2. Add this documentation package to the repository, preferably under `/docs`.
3. Ask Antigravity to read all documents before changing code.
4. Create the React/Vite/TypeScript application and Supabase project.
5. Implement database migrations and RLS before connecting feature screens.
6. Follow `IMPLEMENTATION_ROADMAP.md` in order.
7. Keep documentation updated whenever an approved behavior or schema changes.

## Decision log

| Date | Decision | Status |
|---|---|---|
| 2026-11-30 | PWA, Supabase cloud database, manual transactions, email + Google login, dashboard notifications, no offline writes in v1.0 | Approved baseline |
| 2026-11-30 | Personal-only experience in v1.0; schema scoped by user for future family support | Approved baseline |
