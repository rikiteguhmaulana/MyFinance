# MyFinance — Database Schema and ERD

**Version:** 1.0  
**Database:** Supabase PostgreSQL  
**Status:** Logical schema baseline; convert to reviewed SQL migrations before production

## 1. Design principles

1. Every user-owned business record includes `user_id UUID NOT NULL`.
2. `user_id` references `auth.users(id)` with an appropriate deletion policy.
3. Use UUID primary keys.
4. Use `NUMERIC(18,2)` for monetary values. In IDR v1.0, UI input should be whole Rupiah; database may retain scale 2 for extensibility.
5. Use `DATE` for transaction dates and due dates; use `TIMESTAMPTZ` for event timestamps.
6. Store timestamps in UTC; display using `Asia/Jakarta`.
7. Use foreign keys and composite ownership constraints to prevent cross-user references.
8. Use soft archive for accounts/categories rather than destructive deletion.
9. Financial multi-row operations must be performed through database functions/RPC or server-side transactions.
10. RLS is mandatory for every exposed user-owned table.

## 2. Recommended enums

- `account_type`: `bank`, `e_wallet`, `cash`, `other`
- `transaction_type`: `income`, `expense`
- `category_type`: `income`, `expense`
- `debt_type`: `payable`, `receivable`
- `record_status`: `active`, `archived`
- `goal_status`: `active`, `achieved`, `cancelled`
- `bill_status`: `unpaid`, `partially_paid`, `paid`, `cancelled`
- `recurrence_type`: `none`, `weekly`, `monthly`, `yearly`
- `notification_type`: `bill_due`, `bill_overdue`, `budget_threshold`, `system`

Do not store transfer-in or transfer-out as ordinary income/expense transactions. Transfers have their own entity and paired ledger entries.

## 3. Tables

### 3.1 `profiles`

One row per authenticated user.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK, FK to `auth.users(id)` |
| `full_name` | TEXT | nullable |
| `avatar_url` | TEXT | nullable |
| `currency` | TEXT | default `IDR`, v1.0 only IDR |
| `timezone` | TEXT | default `Asia/Jakarta` |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

### 3.2 `user_settings`

| Column | Type | Rules |
|---|---|---|
| `user_id` | UUID | PK/FK to profiles |
| `theme` | TEXT | `light`, `dark`, `system` |
| `hide_balance` | BOOLEAN | default false |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

### 3.3 `accounts`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `name` | TEXT | required |
| `account_type` | account_type | required |
| `institution_name` | TEXT | nullable |
| `initial_balance` | NUMERIC(18,2) | default 0, non-negative unless explicitly supporting overdraft |
| `opening_date` | DATE | required |
| `color` | TEXT | nullable |
| `icon` | TEXT | nullable |
| `is_archived` | BOOLEAN | default false |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

Recommended constraints:
- `UNIQUE (id, user_id)` to support composite ownership foreign keys.
- `CHECK (initial_balance >= 0)` if overdraft is not supported.
- Account names should not be blank.

### 3.4 `categories`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `name` | TEXT | required |
| `type` | category_type | required |
| `icon` | TEXT | nullable |
| `color` | TEXT | nullable |
| `is_default` | BOOLEAN | default false |
| `is_archived` | BOOLEAN | default false |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

Use a uniqueness rule for active category names per user and type, if desired. Seed default categories per user; do not make user data depend on a shared mutable global category row.

### 3.5 `transactions`

This is the canonical record for income, expense, and account ledger movements created by transfer/payment operations.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `account_id` | UUID | account owned by same user |
| `category_id` | UUID | nullable; required for ordinary income/expense if product policy requires |
| `type` | transaction_type | `income` or `expense` |
| `amount` | NUMERIC(18,2) | strictly > 0 |
| `transaction_date` | DATE | required |
| `description` | TEXT | nullable |
| `notes` | TEXT | nullable |
| `source` | TEXT | e.g. `manual`, `transfer`, `bill_payment`, `debt_settlement` |
| `transfer_id` | UUID | nullable FK to transfers; used only for transfer ledger rows |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

A transfer creates two ledger rows:
- source account: `type='expense'`, `source='transfer'`, `transfer_id` set;
- destination account: `type='income'`, `source='transfer'`, `transfer_id` set.

These rows affect account balances but MUST be excluded from income/expense analytics, budgets, and cash-flow reports by filtering `source <> 'transfer'`. UI labels must show them as transfers, not ordinary expense/income.

For bill/debt principal operations, the transaction `source` and linked record determine whether it belongs in ordinary expense/income reporting. Prefer an explicit `classification` or `is_reportable` field rather than relying only on free-form text. Recommended addition:
- `cash_flow_class`: `income`, `expense`, `transfer`, `liability_increase`, `liability_decrease`, `receivable_increase`, `receivable_decrease`, `fee`, `interest`.
This avoids misclassification. Final SQL should use an enum or constrained text field.

### 3.6 `transfers`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `source_account_id` | UUID | required, owned by user |
| `destination_account_id` | UUID | required, owned by user |
| `amount` | NUMERIC(18,2) | > 0 |
| `fee_amount` | NUMERIC(18,2) | default 0, >= 0 |
| `transaction_date` | DATE | required |
| `description` | TEXT | nullable |
| `created_at` | TIMESTAMPTZ | default now() |

Constraints:
- source and destination must differ.
- both accounts must belong to same `user_id`.
- one transfer must create exactly one debit ledger row and one credit ledger row.
- fee is a separate expense transaction on the source account, category such as Bank Fees.
- create/edit/delete transfer must be atomic.
- use an RPC function such as `create_transfer(...)`; do not let the client insert partial transfer rows directly.

### 3.7 `budgets`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `name` | TEXT | required |
| `period_start` | DATE | required |
| `period_end` | DATE | required, >= start |
| `total_limit` | NUMERIC(18,2) | > 0 |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

### 3.8 `budget_categories`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `budget_id` | UUID | FK budget owned by same user |
| `category_id` | UUID | FK expense category owned by same user |
| `amount_limit` | NUMERIC(18,2) | > 0 |

Add unique `(budget_id, category_id)`.

### 3.9 `wishlist`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `name` | TEXT | required |
| `goal_type` | TEXT | `purchase`, `savings`, `emergency_fund`, `other` |
| `target_amount` | NUMERIC(18,2) | > 0 |
| `target_date` | DATE | nullable or required by UI decision |
| `priority` | TEXT | `low`, `medium`, `high` |
| `status` | goal_status | default active |
| `notes` | TEXT | nullable |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

### 3.10 `wishlist_contributions`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `wishlist_id` | UUID | FK wishlist owned by same user |
| `amount` | NUMERIC(18,2) | > 0 |
| `contribution_date` | DATE | required |
| `account_id` | UUID | nullable; informational source account |
| `notes` | TEXT | nullable |
| `created_at` | TIMESTAMPTZ | default now() |

A contribution is a planning allocation only. It does not alter account balance. If money is actually moved to a separate bank account, record a transfer independently.

### 3.11 `bills`

Use one row per bill series/template or one-time bill.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `name` | TEXT | required |
| `amount` | NUMERIC(18,2) | > 0 |
| `due_date` | DATE | required for next occurrence |
| `recurrence` | recurrence_type | default none |
| `recurrence_interval` | INTEGER | default 1, > 0 |
| `category_id` | UUID | nullable, expense category |
| `is_active` | BOOLEAN | default true |
| `notes` | TEXT | nullable |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

### 3.12 `bill_occurrences`

A separate occurrence table prevents recurring bill history from being overwritten.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `bill_id` | UUID | FK bill owned by same user |
| `period_key` | TEXT | unique per bill, e.g. `2026-12` |
| `due_date` | DATE | required |
| `amount_due` | NUMERIC(18,2) | > 0 |
| `status` | bill_status | default unpaid |
| `created_at` | TIMESTAMPTZ | default now() |

Unique `(bill_id, period_key)` prevents duplicate occurrences.

### 3.13 `bill_payments`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `bill_occurrence_id` | UUID | FK occurrence owned by same user |
| `transaction_id` | UUID | FK linked expense transaction |
| `amount_paid` | NUMERIC(18,2) | > 0 |
| `paid_at` | TIMESTAMPTZ | default now() |

Partial payments are supported. Occurrence becomes paid when sum of payments equals amount due; partially paid when sum is between zero and amount due. Reject overpayment in v1.0 unless an explicit overpayment rule is approved.

### 3.14 `debts`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `debt_type` | debt_type | payable or receivable |
| `counterparty_name` | TEXT | required |
| `principal_amount` | NUMERIC(18,2) | > 0 |
| `transaction_date` | DATE | required |
| `due_date` | DATE | nullable |
| `notes` | TEXT | nullable |
| `status` | TEXT | `open`, `partially_settled`, `settled`, `cancelled` |
| `created_at` | TIMESTAMPTZ | default now() |
| `updated_at` | TIMESTAMPTZ | default now() |

### 3.15 `debt_payments`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `debt_id` | UUID | FK debt owned by same user |
| `transaction_id` | UUID | FK cash transaction |
| `amount` | NUMERIC(18,2) | > 0 |
| `payment_date` | DATE | required |
| `notes` | TEXT | nullable |

Debt settlement transaction must carry an explicit classification so principal does not inflate ordinary expense/income totals.

### 3.16 `notifications`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `type` | notification_type | required |
| `title` | TEXT | required |
| `message` | TEXT | required |
| `reference_type` | TEXT | nullable |
| `reference_id` | UUID | nullable |
| `scheduled_date` | DATE | required |
| `is_read` | BOOLEAN | default false |
| `dedupe_key` | TEXT | required |
| `created_at` | TIMESTAMPTZ | default now() |

Unique `(user_id, dedupe_key)` prevents duplicate reminders.

### 3.17 `attachments`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `transaction_id` | UUID | FK transaction |
| `storage_path` | TEXT | required |
| `file_name` | TEXT | required |
| `mime_type` | TEXT | required |
| `file_size` | BIGINT | > 0 |
| `created_at` | TIMESTAMPTZ | default now() |

### 3.18 `audit_logs`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK auth.users |
| `entity_table` | TEXT | required |
| `entity_id` | UUID | required |
| `action` | TEXT | insert/update/delete |
| `old_data` | JSONB | nullable |
| `new_data` | JSONB | nullable |
| `created_at` | TIMESTAMPTZ | default now() |

Do not log passwords, OAuth secrets, access tokens, or sensitive credentials.

## 4. Entity relationship diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : has
    AUTH_USERS ||--|| USER_SETTINGS : configures
    AUTH_USERS ||--o{ ACCOUNTS : owns
    AUTH_USERS ||--o{ CATEGORIES : owns
    AUTH_USERS ||--o{ TRANSACTIONS : records
    ACCOUNTS ||--o{ TRANSACTIONS : contains
    CATEGORIES ||--o{ TRANSACTIONS : classifies
    AUTH_USERS ||--o{ TRANSFERS : creates
    ACCOUNTS ||--o{ TRANSFERS : source
    ACCOUNTS ||--o{ TRANSFERS : destination
    AUTH_USERS ||--o{ BUDGETS : creates
    BUDGETS ||--o{ BUDGET_CATEGORIES : contains
    CATEGORIES ||--o{ BUDGET_CATEGORIES : limits
    AUTH_USERS ||--o{ WISHLIST : creates
    WISHLIST ||--o{ WISHLIST_CONTRIBUTIONS : receives
    AUTH_USERS ||--o{ BILLS : creates
    BILLS ||--o{ BILL_OCCURRENCES : schedules
    BILL_OCCURRENCES ||--o{ BILL_PAYMENTS : receives
    TRANSACTIONS ||--o{ BILL_PAYMENTS : settles
    AUTH_USERS ||--o{ DEBTS : tracks
    DEBTS ||--o{ DEBT_PAYMENTS : receives
    TRANSACTIONS ||--o{ DEBT_PAYMENTS : records
    AUTH_USERS ||--o{ NOTIFICATIONS : receives
    AUTH_USERS ||--o{ ATTACHMENTS : owns
    TRANSACTIONS ||--o{ ATTACHMENTS : has
    AUTH_USERS ||--o{ AUDIT_LOGS : generates
```

## 5. Critical schema decision: canonical ledger

Do not calculate balances from UI state or from multiple unrelated ad hoc tables.

Recommended model:
- `transactions` is the ledger for account movements.
- `transfers` is the transfer business record.
- Each transfer produces two linked ledger transactions in one database transaction.
- Bill and debt payment rows reference the ledger transaction that moved money.
- Add explicit `cash_flow_class` (or equivalent constrained field) to ledger rows to distinguish ordinary income/expense from transfers, debt principal, receivable principal, fees, and interest.
- Use database functions/RPC for creating, editing, and reversing compound financial events.

Suggested `cash_flow_class` values:
`income`, `expense`, `transfer`, `payable_increase`, `payable_decrease`, `receivable_increase`, `receivable_decrease`, `fee`, `interest_income`, `interest_expense`.

A simpler implementation is acceptable only if it preserves these semantics and passes all financial tests.

## 6. Balance and reporting query rules

Account balance:
- opening balance
- plus ledger credits/income
- minus ledger debits/expense
- include transfer-in and transfer-out ledger entries
- include debt/receivable cash movement
- exclude non-cash planning allocations

Income report:
- include `income` and `interest_income` only.
- exclude transfer-in and borrowing proceeds.

Expense report:
- include `expense`, `fee`, and `interest_expense`.
- exclude transfer-out and repayment of debt principal.

Cash flow report:
- define and label operating income/expense separately from financing/transfer movements.
- transfers between owned accounts net to zero across all accounts.

## 7. Indexes

At minimum:
- `accounts(user_id, is_archived)`
- `transactions(user_id, transaction_date DESC)`
- `transactions(user_id, account_id, transaction_date DESC)`
- `transactions(user_id, category_id, transaction_date DESC)`
- `transactions(user_id, type, transaction_date DESC)`
- `transfers(user_id, transaction_date DESC)`
- `bill_occurrences(user_id, due_date, status)`
- `debt_payments(user_id, debt_id, payment_date)`
- `notifications(user_id, is_read, scheduled_date)`
- `audit_logs(user_id, created_at DESC)`

## 8. RLS and ownership

Enable RLS on all user-owned tables.

For normal user-facing operations:
- SELECT: `auth.uid() = user_id`
- INSERT: `auth.uid() = user_id`
- UPDATE: `auth.uid() = user_id` in both `USING` and `WITH CHECK`
- DELETE: `auth.uid() = user_id`, only where deletion is permitted by business rules.

For child records, enforce both RLS and ownership-safe foreign keys/constraints. A row must not reference another user's account, category, bill, debt, or transaction.

Use composite foreign keys such as `(account_id, user_id)` referencing a unique `(id, user_id)` pair where appropriate.

Never rely only on frontend filtering for data isolation.

## 9. Database functions/RPC candidates

Implement atomic functions for:
- `create_transfer`
- `update_transfer`
- `delete_or_reverse_transfer`
- `record_bill_payment`
- `record_debt_payment`
- `record_receivable_collection`
- `create_opening_balance_adjustment` (only if opening balance is editable after account creation)

Each function must:
1. Validate authenticated user.
2. Validate ownership of all referenced records.
3. Validate amount and state.
4. Perform all linked writes atomically.
5. Return canonical updated records.
6. Be covered by integration tests.

## 10. Migrations

- Use sequential, version-controlled SQL migrations.
- Do not manually change production schema without a migration.
- Keep seed data separate from schema migrations.
- Migrations must be reviewed for constraints, indexes, RLS, and rollback implications.
- Do not put real credentials or personal data in seed files.
