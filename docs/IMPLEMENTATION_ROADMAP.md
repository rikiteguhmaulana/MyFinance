# MyFinance — Implementation Roadmap

**Version:** 1.0  
**Implementation tool:** Antigravity  
**Repository:** GitHub  
**Approach:** phased, test-gated implementation

## 1. Delivery strategy

Build a complete v1.0 product through small, verifiable phases. Do not ask the coding agent to generate every feature in one uncontrolled operation.

Each phase must end with:
1. Code review.
2. TypeScript/build checks.
3. Relevant unit/integration tests.
4. Manual UI verification.
5. Updated documentation.
6. Git commit with a clear message.

## 2. Phase plan

### Phase 0 — Repository and project foundation

Deliverables:
- React + Vite + TypeScript project.
- Tailwind and accessible UI component setup.
- ESLint/Prettier and TypeScript strict mode.
- React Router.
- TanStack Query.
- Zod.
- Recharts.
- PWA manifest and icons.
- `.env.example`.
- README and environment setup instructions.

Exit gate:
- Clean install works.
- Development server runs.
- Production build succeeds.
- No secrets committed.

### Phase 1 — Supabase foundation and authentication

Deliverables:
- Supabase project connection.
- SQL migrations framework.
- Profiles and user settings.
- Email/password authentication.
- Google OAuth configuration guide.
- Protected routes.
- Initial RLS policies.
- User onboarding and default category seeding.

Exit gate:
- Sign-up, sign-in, sign-out, password reset, and Google OAuth work.
- Unauthenticated access is blocked.
- RLS isolation test passes.

### Phase 2 — Ledger, accounts, categories, and transactions

Deliverables:
- Accounts CRUD/archive.
- Categories CRUD/archive.
- Transaction creation/edit/delete.
- Transfer RPC with paired ledger entries.
- Account balance query/service.
- Transaction list, filters, and search.

Exit gate:
- Income, expense, and transfer integration tests pass.
- Failed transfer leaves no partial ledger movement.
- Consolidated balance remains correct.
- No transfer counted as income/expense.

### Phase 3 — Dashboard and budgets

Deliverables:
- Dashboard summary cards.
- Recent transactions.
- Cash-flow chart.
- Category expense chart.
- Period filters.
- Budgets and category limits.
- Budget threshold indicators.

Exit gate:
- Dashboard metrics match database queries.
- Period boundaries and timezone tests pass.
- Transfers and principal settlements are excluded from ordinary budget spending.

### Phase 4 — Wishlist and goals

Deliverables:
- Wishlist CRUD.
- Contributions/allocations.
- Progress and remaining amount.
- Target date estimate.
- Goal status.

Exit gate:
- Allocation does not change account balance.
- Contribution reversal recalculates progress correctly.

### Phase 5 — Bills and dashboard reminders

Deliverables:
- Bill templates.
- Bill occurrences.
- Recurrence generation.
- Partial payment records.
- Atomic payment RPC.
- Dashboard reminder generation and deduplication.
- Read/unread notifications.

Exit gate:
- No duplicate recurring occurrences/reminders.
- Partial and full payments reconcile.
- Failed payment rolls back completely.

### Phase 6 — Debt and receivables

Deliverables:
- Payable and receivable records.
- Partial settlement.
- Linked cash transactions.
- Outstanding balance.
- Settlement status.

Exit gate:
- Principal borrowing/repayment/collection is not misclassified as ordinary income/expense.
- Overpayment is rejected.
- Linked history is preserved.

### Phase 7 — Reports and exports

Deliverables:
- Daily/weekly/monthly/yearly/custom reports.
- Category/account filters.
- Period comparison.
- PDF export.
- Spreadsheet export.

Exit gate:
- Exported totals match screen and database.
- Transfer and financing classifications are correct.

### Phase 8 — Settings, backup, restore, and PWA hardening

Deliverables:
- Light/dark/system theme.
- Hide-balance preference.
- Profile settings.
- Versioned export/backup.
- Validated restore flow.
- PWA installability.
- Safe static caching policy.

Exit gate:
- Backup/restore round-trip test passes.
- No private API response is cached as public.
- App does not claim offline writes.

### Phase 9 — QA and release

Deliverables:
- Full acceptance test run.
- Responsive QA.
- Security review.
- RLS review.
- Error and empty-state review.
- Production deployment to Cloudflare Pages.
- Deployment and rollback documentation.

Exit gate:
- All release gates in `ACCEPTANCE_CRITERIA.md` pass.

## 3. Required engineering conventions

- TypeScript strict mode.
- Feature-based folder structure.
- Shared currency/date formatters.
- Shared Zod schemas.
- No direct Supabase calls scattered across presentation components; use feature services/repositories.
- Financial writes use typed service methods and database RPC where atomicity is required.
- No `any` unless justified and documented.
- No hard-coded production financial data.
- No silent catch blocks.
- Loading, empty, and error states for every data-driven screen.
- Confirm destructive actions.
- Keep accessibility in mind.
- Keep migrations and generated database types in version control.

## 4. Suggested project structure

```text
myfinance/
├── public/
│   ├── icons/
│   └── manifest.webmanifest
├── src/
│   ├── app/
│   │   ├── router/
│   │   ├── providers/
│   │   └── layouts/
│   ├── components/
│   │   ├── ui/
│   │   ├── charts/
│   │   ├── forms/
│   │   └── common/
│   ├── features/
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── accounts/
│   │   ├── transactions/
│   │   ├── categories/
│   │   ├── budgets/
│   │   ├── wishlist/
│   │   ├── bills/
│   │   ├── debts/
│   │   ├── reports/
│   │   ├── notifications/
│   │   └── settings/
│   ├── lib/
│   │   ├── supabase/
│   │   ├── calculations/
│   │   ├── validations/
│   │   └── formatters/
│   ├── services/
│   ├── types/
│   ├── hooks/
│   └── styles/
├── supabase/
│   ├── migrations/
│   └── seed.sql
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── docs/
├── .env.example
├── package.json
└── README.md
```

## 5. Antigravity operating instructions

Before coding:
1. Read all files in `/docs`.
2. Summarize requirements and identify contradictions.
3. Propose the exact files and migrations for the current phase.
4. Do not start a later phase until the current phase passes its exit gate.

During coding:
- Inspect existing repository before modifying it.
- Preserve working features.
- Prefer small changes.
- Never replace real data access with hard-coded mock values.
- Never create fake success messages.
- Never expose secret keys.
- Do not disable RLS to make a feature work.
- Do not bypass failed tests.
- Ask before making a material scope/schema change.

After coding:
- Run lint, typecheck, build, and relevant tests.
- Report changed files.
- Report commands and actual test results.
- List known limitations honestly.
- Update docs if behavior/schema changed.

## 6. Git workflow

Suggested branches:
- `main`: stable/release.
- `develop`: integration.
- `feature/<module-name>`: feature work.
- `fix/<issue-name>`: bug fixes.

Suggested commit messages:
- `feat(accounts): add account management`
- `feat(transactions): add atomic transfer flow`
- `fix(reports): exclude transfers from expenses`
- `test(ledger): add balance reconciliation cases`
- `docs: update v1.0 acceptance criteria`

## 7. Release checklist

- [ ] Supabase migrations applied to target project.
- [ ] RLS enabled and tested.
- [ ] OAuth redirect URLs configured.
- [ ] Environment variables configured in Cloudflare Pages.
- [ ] No secrets in Git history.
- [ ] Production build passes.
- [ ] Financial integration tests pass.
- [ ] Backup and restore verified.
- [ ] PWA install verified on desktop and mobile.
- [ ] Privacy and security checks completed.
- [ ] README and setup instructions updated.
