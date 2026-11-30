# MyFinance — Acceptance Criteria and Test Plan

**Version:** 1.0  
**Purpose:** Objective pass/fail criteria for implementation completion

## 1. Test principles

- Test against a disposable test user and isolated test data.
- Never use a real user's financial records as test fixtures.
- Every financial calculation must have unit tests.
- Compound financial actions must have integration tests against PostgreSQL/Supabase.
- RLS must be tested using at least two distinct authenticated test users.
- UI tests must verify loading, empty, success, and error states.
- A feature is not complete because its page renders; all relevant criteria must pass.

## 2. Authentication

| ID | Given | When | Then |
|---|---|---|---|
| AC-AUTH-01 | A new email | User registers with valid credentials | Account is created and email verification behavior follows Supabase configuration |
| AC-AUTH-02 | A registered user | User signs in with correct password | User reaches protected app |
| AC-AUTH-03 | A registered user | User enters incorrect password | Login is rejected with safe error message |
| AC-AUTH-04 | Google OAuth configured | User completes Google sign-in | User reaches app with valid Supabase session |
| AC-AUTH-05 | Authenticated user | User signs out | Protected data is no longer accessible |
| AC-AUTH-06 | Unauthenticated browser | User opens protected route | User is redirected to sign-in |
| AC-AUTH-07 | User A and User B | User A attempts to query User B data | RLS denies access |

## 3. Accounts

| ID | Given | When | Then |
|---|---|---|---|
| AC-ACC-01 | Authenticated user | Creates BRI bank account with opening balance Rp1,000,000 | Account appears with correct opening balance |
| AC-ACC-02 | Existing account | User edits display name | Metadata changes; ledger history remains |
| AC-ACC-03 | Account with transactions | User archives account | Account is archived; transactions remain |
| AC-ACC-04 | Archived account | User attempts new transaction | Operation is rejected |
| AC-ACC-05 | Multiple active accounts | Dashboard loads | Total equals sum of active account balances |
| AC-ACC-06 | Account has non-zero balance | User archives it | UI warns and does not silently discard balance/history |

## 4. Transactions and ledger

| ID | Given | When | Then |
|---|---|---|---|
| AC-TRX-01 | Account balance Rp1,000,000 | User records income Rp250,000 | Balance becomes Rp1,250,000 |
| AC-TRX-02 | Account balance Rp1,000,000 | User records expense Rp100,000 | Balance becomes Rp900,000 |
| AC-TRX-03 | Source Rp1,000,000 and destination Rp200,000 | User transfers Rp300,000 | Source Rp700,000; destination Rp500,000 |
| AC-TRX-04 | Same transfer | Consolidated balance is queried | Total remains Rp1,200,000 |
| AC-TRX-05 | Transfer request has invalid destination | Transfer is attempted | No debit or credit leg is persisted |
| AC-TRX-06 | Valid transaction | User edits amount | Balance and reports recalculate correctly |
| AC-TRX-07 | Unlinked ordinary transaction | User deletes with confirmation | Ledger effect is reversed/removed consistently |
| AC-TRX-08 | Transaction referenced by payment | User tries direct deletion | Deletion is blocked or controlled reversal is used |
| AC-TRX-09 | User double-clicks save | Request is submitted twice | Only one financial event is created |
| AC-TRX-10 | Negative, zero, or invalid amount | User submits | Validation rejects request |
| AC-TRX-11 | Transaction belongs to User A | User B changes its ID in API request | Database denies operation |

## 5. Budget

| ID | Given | When | Then |
|---|---|---|---|
| AC-BUD-01 | Category limit Rp1,000,000 | Eligible expenses total Rp800,000 | Usage shows 80% |
| AC-BUD-02 | Same budget | Eligible expenses total Rp1,100,000 | Usage shows 110% and exceeded state |
| AC-BUD-03 | Same budget | User transfers Rp200,000 between accounts | Budget usage is unchanged |
| AC-BUD-04 | Same budget | User records debt principal repayment | Ordinary category budget is unchanged |
| AC-BUD-05 | Expense is edited/deleted | Budget view refreshes | Actual spending is recalculated |

## 6. Wishlist

| ID | Given | When | Then |
|---|---|---|---|
| AC-WISH-01 | Goal target Rp8,000,000 | User adds allocation Rp2,000,000 | Progress shows 25% |
| AC-WISH-02 | Goal has allocation | Dashboard balance is queried | Account balance is unchanged |
| AC-WISH-03 | Goal target is reached | Valid contribution reaches target | Goal can be marked achieved |
| AC-WISH-04 | Contribution is reversed | Progress is recalculated | Progress and remaining amount are correct |
| AC-WISH-05 | Target date changes | User saves new date | Monthly estimate recalculates |

## 7. Bills

| ID | Given | When | Then |
|---|---|---|---|
| AC-BILL-01 | Bill due in 7 days | Dashboard reminder generation runs | H-7 reminder appears once |
| AC-BILL-02 | Same occurrence | Reminder generation runs repeatedly | No duplicate reminder |
| AC-BILL-03 | Bill amount Rp300,000 | User pays Rp100,000 | Outstanding Rp200,000; status partially paid |
| AC-BILL-04 | Outstanding Rp200,000 | User pays Rp200,000 | Status paid; linked expense ledger exists |
| AC-BILL-05 | Outstanding Rp100,000 | User attempts payment Rp150,000 | Payment is rejected |
| AC-BILL-06 | Recurring monthly bill | Occurrence generation runs repeatedly | Exactly one occurrence per period |
| AC-BILL-07 | Payment operation fails mid-process | Database transaction rolls back | No orphan payment or mismatched bill status |

## 8. Debts and receivables

| ID | Given | When | Then |
|---|---|---|---|
| AC-DEBT-01 | Payable principal Rp1,000,000 | User records borrowing proceeds | Cash increases; payable increases; income report does not |
| AC-DEBT-02 | Payable Rp1,000,000 | User repays Rp300,000 principal | Cash decreases; payable Rp700,000; ordinary expense unchanged |
| AC-DEBT-03 | Receivable Rp500,000 | User collects Rp200,000 principal | Cash increases; receivable Rp300,000; ordinary income unchanged |
| AC-DEBT-04 | Outstanding principal Rp100,000 | User attempts settlement Rp150,000 | Operation is rejected |
| AC-DEBT-05 | Outstanding reaches zero | Settlement is saved | Status becomes settled |

## 9. Dashboard and reports

| ID | Given | When | Then |
|---|---|---|---|
| AC-DASH-01 | User has accounts and transactions | Dashboard loads | All totals match database calculation |
| AC-DASH-02 | User selects a month | Dashboard recalculates | Period metrics use transaction date in Asia/Jakarta |
| AC-DASH-03 | User selects custom range | Report loads | Only transactions in inclusive date range are included |
| AC-DASH-04 | Transfers exist | Expense report loads | Transfer principal is excluded |
| AC-DASH-05 | Debt borrowing exists | Income report loads | Borrowing principal is excluded |
| AC-DASH-06 | Debt repayment exists | Expense report loads | Debt principal is excluded |
| AC-REPORT-01 | Report filters selected | User exports PDF | PDF totals match on-screen report |
| AC-REPORT-02 | Report filters selected | User exports spreadsheet | Rows and totals match source data |
| AC-REPORT-03 | No transactions exist | Dashboard loads | Clear empty state; no fabricated values |

## 10. Security, backup, and PWA

| ID | Given | When | Then |
|---|---|---|---|
| AC-SEC-01 | Unauthenticated client | Queries private tables | Access denied |
| AC-SEC-02 | User A and User B | A queries or mutates B records | RLS denies access |
| AC-SEC-03 | Frontend build | Bundle is inspected | No service-role secret is present |
| AC-SEC-04 | Private attachment | Other user requests its path | Access denied |
| AC-BACKUP-01 | User has data | User exports backup | Versioned backup contains owned records |
| AC-BACKUP-02 | Malformed backup | User attempts restore | Restore rejected without partial mutation |
| AC-BACKUP-03 | Valid backup | User restores according to selected policy | Data restored and integrity checked |
| AC-PWA-01 | Production deployment | User opens supported browser | App is installable |
| AC-PWA-02 | Offline browser | User attempts financial write | App clearly reports connection required; no false success |
| AC-PWA-03 | User changes theme | App reloads | Theme preference persists |

## 11. End-to-end financial scenario

Initial balances:
- BRI: Rp5,000,000
- GoPay: Rp500,000
- Cash: Rp500,000
- Consolidated initial balance: Rp6,000,000

Events:
1. Salary income to BRI: Rp3,000,000.
2. Food expense from GoPay: Rp50,000.
3. Transfer BRI to GoPay: Rp500,000.
4. Cash purchase: Rp100,000.

Expected balances:
- BRI: Rp7,500,000.
- GoPay: Rp950,000.
- Cash: Rp400,000.
- Total: Rp8,850,000.
- Reportable income: Rp3,000,000.
- Reportable expense: Rp150,000.
- Net cash flow: Rp2,850,000.
- Transfer excluded from income/expense.

This scenario must pass as an automated integration test.

## 12. Release gate

A release candidate is accepted only when:
- All MUST requirements are implemented.
- All applicable acceptance criteria pass.
- Financial unit/integration tests pass.
- RLS tests pass for two separate users.
- No known critical/high severity security defect remains.
- No critical balance/report mismatch remains.
- Mobile and desktop layouts are usable.
- Backup/restore is tested.
- Production environment variables and OAuth redirect URLs are configured safely.
