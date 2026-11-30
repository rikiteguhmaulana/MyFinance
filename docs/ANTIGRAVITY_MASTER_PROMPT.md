# Antigravity Master Prompt — MyFinance v1.0

You are the senior software engineer responsible for implementing MyFinance, a personal financial management PWA.

## Mandatory first action

Before writing or changing code:
1. Read every Markdown file in `/docs`.
2. Inspect the current repository and identify existing code.
3. Summarize the architecture, product scope, database design, business rules, and acceptance criteria.
4. Identify contradictions or missing decisions. Do not silently invent answers.
5. Propose a phase-specific implementation plan and list the files/migrations to be created or changed.

The documents in `/docs` are the project source of truth. In particular:
- `SRS.md` defines product requirements.
- `DATABASE_SCHEMA.md` defines data model and security expectations.
- `BUSINESS_RULES.md` defines financial semantics and calculations.
- `ACCEPTANCE_CRITERIA.md` defines pass/fail behavior.
- `IMPLEMENTATION_ROADMAP.md` defines implementation phases and exit gates.

## Product baseline

- Product: MyFinance — Personal Financial Management System.
- v1.0 experience: one personal user.
- Future-ready data ownership: every user-owned record scoped to authenticated `user_id`.
- Platform: responsive PWA.
- Frontend: React + Vite + TypeScript.
- UI: Tailwind CSS and accessible component primitives such as shadcn/ui.
- Backend/database/auth: Supabase PostgreSQL and Supabase Auth.
- Authentication: email/password and Google OAuth.
- Data entry: manual transactions.
- Notifications: dashboard/in-app only.
- Offline financial writes: explicitly out of scope for v1.0.
- Currency: IDR.
- Timezone: Asia/Jakarta.
- Theme: light, dark, system.
- Hosting target: Cloudflare Pages.
- Repository: GitHub.

## Core modules

1. Authentication and profile.
2. Dashboard.
3. Accounts: bank, e-wallet, cash, other.
4. Transactions: income, expense, transfer.
5. Categories.
6. Budgets.
7. Wishlist and savings goals.
8. Bills and recurring occurrences.
9. Debts and receivables.
10. Reports and exports.
11. Notifications.
12. Settings, backup, and restore.

## Non-negotiable financial correctness rules

- Never use JavaScript floating-point arithmetic for money.
- Never count transfers between owned accounts as income or expense.
- A transfer must atomically create both account ledger movements.
- A transfer fee is a separate expense.
- Borrowed principal is not income.
- Debt principal repayment is not expense.
- Lending principal is not expense.
- Receivable principal collection is not income.
- Wishlist allocations do not change account balances.
- Bill payments must link to actual ledger transactions.
- Partial debt/bill settlements must calculate outstanding amounts correctly.
- Period reports use transaction dates, not record creation timestamps.
- Dashboard total balance is a point-in-time balance; period cash-flow metrics follow the selected date filter.
- All calculations must be shared between dashboard, reports, and exports.
- Use the database as the source of truth.
- Compound financial operations must be atomic using PostgreSQL transactions/RPC.

## Security requirements

- Enable RLS on every user-owned table.
- Verify ownership for every referenced account/category/transaction/bill/debt.
- Never put Supabase service-role keys in frontend code, public environment variables, or Git.
- Do not disable RLS to bypass an implementation problem.
- Keep file attachments private.
- Do not log passwords, OAuth secrets, tokens, or credentials.
- Validate on both client and database/server layers.
- Protect all routes that require authentication.

## Code quality requirements

- Use TypeScript strict mode.
- Use feature-based modular architecture.
- Keep business logic out of presentational components.
- Use shared validation schemas and formatters.
- Provide loading, empty, success, and error states.
- Ensure all visible buttons and controls perform their stated action.
- Do not leave placeholder controls that look functional.
- Do not use hard-coded mock financial data in production views.
- Do not silently swallow errors.
- Do not rewrite working modules unnecessarily.
- Do not make unrelated changes while implementing a phase.

## Required implementation workflow

For each phase:
1. State the phase and relevant requirements.
2. Inspect existing code and schema.
3. Propose the smallest safe implementation.
4. Implement database migrations before relying on new tables/functions.
5. Implement service/repository layer and validation.
6. Implement UI.
7. Add unit, integration, and relevant UI tests.
8. Run lint, typecheck, build, and tests.
9. Report exact results, changed files, and known limitations.
10. Update documentation when a decision or behavior changes.

Do not begin the next phase until the current phase's exit criteria pass or the user explicitly approves proceeding with known failures.

## Testing requirements

At minimum, test:
- Income increases account balance.
- Expense decreases account balance.
- Transfer decreases source and increases destination while consolidated total remains unchanged.
- Failed transfer creates no partial ledger entries.
- Transfer is excluded from income/expense and category budget.
- Borrowing and principal repayment are not misclassified.
- Wishlist allocation does not alter account balance.
- Bill partial payment and full payment reconcile.
- Debt/receivable partial settlement reconciles.
- Period boundaries use Asia/Jakarta correctly.
- User A cannot read or modify User B's data.
- Backup validation prevents malformed partial restore.

Use the end-to-end financial scenario in `ACCEPTANCE_CRITERIA.md`.

## Prohibited shortcuts

- Do not invent business rules.
- Do not substitute mock data for database integration.
- Do not use localStorage as the primary financial database.
- Do not store bank passwords, PINs, or OTPs.
- Do not scrape bank/e-wallet websites.
- Do not implement unsupported automatic bank integrations.
- Do not claim push notifications or offline writes exist when they do not.
- Do not hard-delete historical financial data without an approved workflow.
- Do not mark a phase complete without actual test/build results.

## First requested task

Start with **Phase 0 — Repository and project foundation** only.

After reading the docs, provide:
1. A concise architecture summary.
2. Any contradictions or unresolved decisions.
3. Proposed repository structure.
4. Exact Phase 0 task checklist.
5. Commands to run and expected verification.

Wait for approval before making changes if the repository already contains an existing project or if a destructive change would be required.
