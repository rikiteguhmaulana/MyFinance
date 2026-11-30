# MyFinance — Business Rules and Financial Calculation Policy

**Version:** 1.0  
**Status:** Authoritative financial logic specification

This document is the source of truth for financial calculations. The frontend must not invent separate calculation rules.

## 1. Monetary representation

- Currency: IDR.
- Display: Indonesian Rupiah format, e.g. `Rp1.250.000`.
- Persist using PostgreSQL `NUMERIC(18,2)` or a consistently adopted integer-minor-unit approach.
- Do not use JavaScript floating-point arithmetic for financial calculations.
- For IDR v1.0, accept whole Rupiah values; reject fractional Rupiah unless explicitly approved.
- Validate amounts as finite, positive values. Zero and negative amounts are invalid for ordinary transaction entry.

## 2. Transaction types and classification

### 2.1 Ordinary income

Examples: salary, freelance income, business income, bonus, gifts received, interest received.

Effect:
- increases account balance;
- increases income report;
- increases net cash flow, subject to the report definition.

### 2.2 Ordinary expense

Examples: food, transport, shopping, bills, entertainment.

Effect:
- decreases account balance;
- increases expense report;
- decreases net cash flow.

### 2.3 Transfer

A transfer moves funds between two accounts owned by the same user.

Effect:
- source account decreases;
- destination account increases;
- consolidated total balance is unchanged, excluding any fee;
- transfer is excluded from income and expense totals;
- transfer is excluded from category budgets.

A transfer must be atomic. It must not be possible to create only the debit or only the credit leg.

### 2.4 Transfer fee

A bank or e-wallet transfer fee is a real expense:
- decrease source account by fee amount;
- classify as fee/expense;
- include in expense reports and an appropriate category;
- do not include fee in the amount received by destination account.

### 2.5 Borrowing money

When the user receives a loan:
- cash/account balance increases;
- payable liability increases;
- principal proceeds are not income;
- net worth does not increase merely because of borrowing.

### 2.6 Lending money

When the user lends money:
- cash/account balance decreases;
- receivable asset increases;
- principal lent is not ordinary expense;
- net worth is unchanged, ignoring credit risk.

### 2.7 Repaying debt principal

- account balance decreases;
- payable liability decreases;
- principal repayment is not ordinary expense.
- Any interest or fee is recorded separately as expense.

### 2.8 Collecting receivable principal

- account balance increases;
- receivable asset decreases;
- principal collection is not ordinary income.
- Any interest received is recorded separately as income.

## 3. Account balance

For an account:

`current_balance = opening_balance + sum(balance_effects of posted ledger entries)`

Where:
- income: positive;
- expense: negative;
- transfer-in: positive;
- transfer-out: negative;
- borrowing proceeds: positive;
- debt principal repayment: negative;
- lending principal: negative;
- receivable principal collection: positive;
- fees and interest follow their actual cash direction.

Planning allocations, budgets, wishlist contributions, reminders, and notes do not change account balance.

The application may calculate balances from ledger rows or maintain a materialized/cache balance, but the ledger must remain authoritative. If a cached balance is used, it must be transactionally maintained and periodically reconcilable.

## 4. Consolidated balance and net worth

### 4.1 Total liquid balance

`total_liquid_balance = sum(current_balance of included active accounts)`

Archived accounts should be excluded from the default active-account total but remain visible in historical reports and an archived-account view. Before archiving an account with a non-zero balance, warn the user and offer to transfer/close the balance; do not silently remove the balance from historical records.

### 4.2 Net worth v1.0

`net_worth = total_liquid_balance + outstanding_receivables - outstanding_payables`

This is a limited net-worth estimate. It excludes physical assets, investments, property, and other liabilities not recorded in MyFinance. Label it accordingly.

## 5. Cash-flow and report definitions

- **Income:** ordinary income and interest income.
- **Expense:** ordinary expenses, fees, and interest expense.
- **Net cash flow:** reportable income minus reportable expense.
- **Transfers:** shown separately where useful; excluded from income and expense.
- **Financing principal:** borrowing, lending, debt principal repayment, and receivable principal collection are shown separately from ordinary income/expense.
- **Period reports:** use transaction date, not creation timestamp.
- **Dashboard total balance:** point-in-time current balance, not limited by selected reporting period.
- **Dashboard period cards and charts:** follow selected date filter.
- **Category spending:** include only expense-classified rows associated with expense categories.
- **Refunds:** record as a linked reversal or categorized refund income according to a single approved policy. Do not silently edit the original expense. Recommended v1.0 approach: record a refund as a separate income-like transaction with a dedicated refund classification and link to the original expense; exclude it from ordinary earned income and show it as expense reduction in net spending analytics.

## 6. Opening balances

- Opening balance is the account's starting point at its opening date.
- It is not ordinary income.
- Editing an opening balance after transactions exist must create a controlled adjustment entry or require a reconciliation workflow.
- Never overwrite opening balance in a way that silently changes historical reports.

## 7. Budgets

- Budget period is an inclusive start and end date.
- Actual spending is the sum of eligible expense-classified transactions in the period.
- Transfers, principal debt repayments, principal lending, wishlist allocations, and account opening balances are excluded.
- Category budget usage is calculated only from the selected category.
- Threshold indicators: 80% warning, 100% reached, greater than 100% exceeded.
- A transaction edit or deletion must recalculate affected budget usage.

## 8. Wishlist and savings goals

- Goal target amount must be greater than zero.
- Contribution amount must be greater than zero.
- Contributions are planning allocations, not expenses and not account balance movements.
- A contribution may optionally reference an account as the intended funding source, but that reference is informational.
- Actual cash movement is separately represented by a transfer or purchase transaction.
- Progress = total valid contributions / target amount × 100%.
- Remaining amount = max(target amount − contributions, 0).
- If target date is in the future, estimated monthly contribution = remaining amount divided by the number of remaining calendar months (minimum denominator 1).
- If target is reached, status may automatically become achieved; preserve the ability to reopen with an audit trail if a contribution is reversed.

## 9. Bills

- A bill template defines the recurring rule; each due instance is a separate occurrence.
- Reminder windows: 7, 3, and 1 calendar day before due date, due date, and overdue.
- Dashboard reminders are generated idempotently.
- A unique deduplication key must prevent duplicate reminder creation for the same user, occurrence, and reminder window.
- Partial payment is supported by payment records.
- Outstanding amount = amount due − sum(valid payments).
- Status: unpaid if paid total is zero; partially_paid if between zero and amount due; paid if equal to amount due; cancelled if explicitly cancelled.
- Reject payment that exceeds outstanding amount in v1.0.
- Payment must create/link a cash ledger transaction and update occurrence atomically.
- Recurring occurrence creation must be idempotent and preserve past occurrences.

## 10. Debts and receivables

- Payable outstanding = principal amount − valid principal repayments.
- Receivable outstanding = principal amount − valid principal collections.
- Payment/collection cannot exceed outstanding principal in v1.0.
- Payable principal repayment reduces cash and payable; it is not ordinary expense.
- Receivable principal collection increases cash and reduces receivable; it is not ordinary income.
- Interest/fees must be separate transactions.
- Mark as settled when outstanding reaches zero.
- Do not delete settlement history when editing a debt record.

## 11. Date and timezone

- Default timezone: `Asia/Jakarta`.
- Transaction date and due date are SQL `DATE` values.
- Event timestamps use `TIMESTAMPTZ` and are stored in UTC.
- Date-only values must not be converted through UTC in a way that changes the calendar date.
- Weekly reporting must define week start consistently; default Monday.
- Monthly/yearly grouping uses the calendar in Asia/Jakarta.

## 12. Editing and deletion

- Editing an ordinary transaction must update its ledger effect and all derived reports.
- Deleting a transaction referenced by a bill/debt payment must be blocked or performed through a controlled reversal workflow.
- Transfers must be edited/deleted as a pair through an atomic operation.
- Prefer reversal entries for posted financial events where preserving audit history is important.
- UI must explain when an operation is blocked due to linked records.

## 13. Rounding and display

- Do not round intermediate calculations.
- Round only for display where necessary.
- Percentage values may display one decimal place.
- Totals must be calculated from precise stored values.
- Use one shared currency formatter across dashboard, tables, charts, and exports.

## 14. Reconciliation

Provide a way to compare an account's recorded balance with a manually observed bank/e-wallet/cash balance. A reconciliation adjustment must be explicit, dated, categorized as an adjustment, and auditable. Never silently overwrite the ledger balance.
