# MyFinance — Software Requirements Specification (SRS)

**Version:** 1.0  
**Date:** 2026-11-30  
**Status:** Approved baseline for implementation planning

## 1. Introduction

### 1.1 Purpose

MyFinance is a personal financial management web application intended to help the user understand where money comes from, where it goes, how much is held across bank accounts/e-wallets/cash, and what financial obligations and goals are upcoming.

### 1.2 Product objectives

- Record income and expenses consistently.
- Track balances across multiple financial accounts.
- Prevent transfers between owned accounts from being misreported as income or expense.
- Plan category budgets and savings goals.
- Track bills, debts, and receivables.
- Present accurate daily, monthly, and yearly reports.
- Provide a secure cloud-backed application accessible from desktop and mobile.
- Establish a data model that can later support family/shared spaces.

### 1.3 User profile

Version 1.0 is designed for one personal user. The database must still isolate records using authenticated `user_id`, so a future multi-user release can introduce households and memberships without weakening data ownership.

### 1.4 Definitions

- **Account:** A place where money is held, such as BRI, GoPay, or cash wallet.
- **Transaction:** A recorded financial event.
- **Transfer:** Movement of money between two accounts owned by the same user.
- **Bill:** An amount expected to be paid by a due date.
- **Debt/payable:** Money the user owes another party.
- **Receivable:** Money another party owes the user.
- **Budget:** Spending limit for a period and optionally one or more categories.
- **Wishlist/goal:** A target purchase or savings objective.
- **Allocation:** A planning designation for money; it is not automatically a cash movement or expense.

## 2. Scope

### 2.1 In scope for v1.0

1. Authentication with email/password and Google OAuth.
2. User profile and preferences.
3. Dashboard with balance, cash flow, category chart, recent transactions, upcoming bills, goals, and debt summary.
4. Account management for bank, e-wallet, cash, and other account types.
5. Manual income, expense, and transfer entry.
6. Custom and default categories.
7. Budgets and category spending limits.
8. Wishlist and savings goals.
9. Bills, recurring schedules, and in-dashboard reminders.
10. Debt and receivable records with partial settlements.
11. Daily, weekly, monthly, yearly, and custom-range reports.
12. Export and restore of user data.
13. Light, dark, and system themes.
14. Installable responsive PWA.

### 2.2 Out of scope for v1.0

- Direct bank/e-wallet API integrations.
- Bank credential collection, scraping, PIN/OTP storage, or automated account access.
- Automatic bank statement synchronization.
- Offline transaction creation and background synchronization.
- Push, SMS, WhatsApp, or email reminders.
- Family member invitations, shared wallets, and role management.
- Investment, property, vehicle, and full asset valuation modules.
- Multi-currency accounting.

## 3. Product environment and technology constraints

| Layer | Baseline |
|---|---|
| Language | TypeScript |
| Frontend | React + Vite |
| Styling | Tailwind CSS |
| UI components | shadcn/ui (or equivalent accessible component system) |
| Database/API/Auth | Supabase |
| Database engine | PostgreSQL |
| Validation | Zod |
| Server state | TanStack Query |
| Charts | Recharts |
| PWA | Vite PWA plugin / Workbox |
| Hosting | Cloudflare Pages |
| Repository | GitHub |

The application must work in current major desktop and mobile browsers. Internet connectivity is required for authenticated data operations in v1.0. The PWA may cache static application assets, but must not imply that financial writes work offline.

## 4. Functional requirements

Priority definitions: **MUST** = required for v1.0 acceptance; **SHOULD** = desirable, may be scheduled after core requirements.

### 4.1 Authentication and profile

| ID | Requirement | Priority |
|---|---|---|
| AUTH-01 | User can register with email and password. | MUST |
| AUTH-02 | User can sign in with email and password. | MUST |
| AUTH-03 | User can sign in with Google OAuth. | MUST |
| AUTH-04 | User can sign out and the session is invalidated client-side. | MUST |
| AUTH-05 | User can request password reset. | MUST |
| AUTH-06 | Protected pages require an authenticated session. | MUST |
| AUTH-07 | Profile stores display name, currency, and timezone. | MUST |
| AUTH-08 | User can update profile and preferences. | SHOULD |

### 4.2 Dashboard

| ID | Requirement | Priority |
|---|---|---|
| DASH-01 | Show current total balance across active accounts. | MUST |
| DASH-02 | Show income for the selected reporting period. | MUST |
| DASH-03 | Show expense for the selected reporting period. | MUST |
| DASH-04 | Show net cash flow for the selected period. | MUST |
| DASH-05 | Show income-versus-expense chart. | MUST |
| DASH-06 | Show expense by category chart. | MUST |
| DASH-07 | Show recent transactions. | MUST |
| DASH-08 | Show unpaid upcoming/overdue bills. | MUST |
| DASH-09 | Show wishlist/goal progress. | MUST |
| DASH-10 | Show outstanding payable and receivable totals. | MUST |
| DASH-11 | Support today, week, month, year, and custom date filters. | MUST |
| DASH-12 | Allow balance values to be hidden. | SHOULD |
| DASH-13 | Display loading, empty, and error states clearly. | MUST |

Dashboard balance is a point-in-time figure, not a period-filtered sum. Income, expense, and cash-flow cards/charts use the selected date period. The UI must label this distinction clearly.

### 4.3 Accounts

| ID | Requirement | Priority |
|---|---|---|
| ACC-01 | Create an account with name and type. | MUST |
| ACC-02 | Support bank, e-wallet, cash, and other types. | MUST |
| ACC-03 | Set opening date and opening balance. | MUST |
| ACC-04 | Edit account metadata. | MUST |
| ACC-05 | Display current balance. | MUST |
| ACC-06 | Display account transaction history. | MUST |
| ACC-07 | Archive an account without deleting history. | MUST |
| ACC-08 | Prevent new transactions on archived accounts. | MUST |
| ACC-09 | Allow an archived account to be reactivated. | SHOULD |
| ACC-10 | Show total balance across active accounts, with archived-account balances separately accessible. | MUST |

### 4.4 Transactions

| ID | Requirement | Priority |
|---|---|---|
| TRX-01 | Create an income transaction. | MUST |
| TRX-02 | Create an expense transaction. | MUST |
| TRX-03 | Create a transfer between two owned accounts. | MUST |
| TRX-04 | Edit an eligible transaction. | MUST |
| TRX-05 | Delete a transaction with confirmation and integrity checks. | MUST |
| TRX-06 | Search transactions by description/notes. | MUST |
| TRX-07 | Filter by date, account, type, and category. | MUST |
| TRX-08 | Sort by date and amount. | MUST |
| TRX-09 | Attach an optional receipt/document using private storage. | SHOULD |
| TRX-10 | Store transaction date separately from creation timestamp. | MUST |
| TRX-11 | Prevent transfers from being included in income/expense totals. | MUST |
| TRX-12 | Prevent duplicate submission when a user double-clicks save. | MUST |

### 4.5 Categories

- Seed sensible default income and expense categories for a new user.
- Allow users to create, rename, recolor, and archive custom categories.
- A category has a type: income or expense.
- Prevent assigning an expense category to income and vice versa.
- Preserve historical transactions when a category is archived.
- Archived categories cannot be selected for new transactions.

### 4.6 Budgets

- Create a budget for a defined date range.
- Set an overall limit and optional per-category limits.
- Show actual eligible expense and percentage consumed.
- Show thresholds at 80%, 100%, and above 100%.
- Exclude transfers, debt principal settlement, and wishlist allocations from ordinary category spending.
- Allow budget history to be viewed after the period ends.

### 4.7 Wishlist and savings goals

- Create a goal with name, target amount, target date, priority, and status.
- Record contributions/allocations and reverse them safely when corrected.
- Show contributed amount, remaining amount, and percentage.
- Estimate required monthly contribution based on remaining amount and time.
- Mark a goal as achieved when contributions reach target; user may also manually close/cancel it.
- An allocation is not an expense and does not reduce account balance unless the user separately records a real transfer or purchase.

### 4.8 Bills

- Create one-time or recurring bills.
- Store amount, due date, recurrence rule, status, and optional category.
- Show due-soon and overdue reminders in the dashboard.
- Support partial payments if enabled by the final UI; otherwise v1.0 may require full settlement per payment.
- Record each payment and link it to a real transaction.
- Mark the bill occurrence paid only when payment records cover the required amount.
- Generate recurring occurrences idempotently; repeated processing must not create duplicate occurrences.
- Dashboard reminder windows: 7 days, 3 days, 1 day, due date, and overdue.

### 4.9 Debts and receivables

- Record payable (money user owes) and receivable (money owed to user).
- Store counterparty, principal amount, date, optional due date, notes, and status.
- Support partial payments/collections.
- Link each settlement to the corresponding cash transaction.
- Display outstanding principal.
- Do not classify principal received from borrowing as income.
- Do not classify repayment of principal as expense.
- Interest/fees, if recorded, must be separate income/expense transactions.

### 4.10 Reports and analytics

- Support daily, weekly, monthly, yearly, and custom date ranges.
- Show income, expense, net cash flow, and category breakdown.
- Support account and category filters.
- Compare two periods.
- Export selected reports to PDF and spreadsheet-compatible format.
- Use the same calculation rules as the dashboard.
- Clearly state selected period, currency, and filters in exported reports.

### 4.11 Notifications

Version 1.0 uses in-app/dashboard notifications only. No push, email, SMS, or WhatsApp delivery is required.

- Create reminders for upcoming and overdue bills.
- Show unread count and read/unread state.
- Avoid duplicate reminders for the same bill occurrence and reminder window.
- A reminder must link to the relevant bill.
- Marking a reminder read must not mark the bill paid.

### 4.12 Backup and restore

- Export all user-owned records in a documented versioned format.
- Include schema/version metadata and export timestamp.
- Validate backup structure before importing.
- Restore must not silently overwrite current data.
- Provide a clear replace/merge policy; v1.0 should default to safe restore into an empty/new profile or an explicit full replacement with confirmation.
- Never export secrets, OAuth tokens, password hashes, or service keys.

## 5. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | Responsive layout for mobile, tablet, and desktop. |
| NFR-02 | Accessible labels, keyboard navigation, and adequate contrast. |
| NFR-03 | Use Asia/Jakarta as the default timezone. |
| NFR-04 | Use IDR as the default currency. |
| NFR-05 | Financial calculations must avoid floating-point arithmetic. |
| NFR-06 | All user-owned tables must enforce RLS. |
| NFR-07 | No Supabase service-role key in client bundle or repository. |
| NFR-08 | Critical multi-record operations must be atomic. |
| NFR-09 | Show actionable loading, validation, and error states. |
| NFR-10 | No production screens may rely on hard-coded demo financial totals. |
| NFR-11 | Provide automated unit and integration tests for financial calculations. |
| NFR-12 | PWA must have valid manifest, icons, and installability. |
| NFR-13 | Static asset caching must not cache private financial API responses as public assets. |
| NFR-14 | Application must not claim offline transaction support in v1.0. |
| NFR-15 | Destructive actions require confirmation and integrity checks. |

## 6. UX requirements

- Desktop: persistent sidebar navigation and top-level account/profile controls.
- Mobile: compact navigation (bottom navigation or accessible menu).
- Primary action: easily accessible “Add transaction”.
- Transaction form must default to a sensible date and require explicit account/type/amount.
- Amounts formatted using Indonesian Rupiah conventions.
- Light, dark, and system theme.
- Hide-balance control.
- Empty states must explain how to add the first account/transaction.
- Never use sample balances in a real user's dashboard.

## 7. Assumptions and open constraints

- v1.0 is single-user in product experience.
- All records are owned by one authenticated `user_id`.
- IDR is the only supported currency in v1.0.
- Transaction entry is manual.
- Internet is required for data reads/writes.
- Dashboard reminders are generated/displayed when the application is opened; no background push delivery is promised.
- The exact treatment of partial bill payments should be confirmed during implementation design; the schema should support payment records regardless.

## 8. Change control

Any requirement change must:
1. Be documented with date and reason.
2. Identify impacted tables, calculations, UI, and tests.
3. Update this SRS and affected technical documents.
4. Add or update acceptance criteria.
5. Be approved before implementation.
