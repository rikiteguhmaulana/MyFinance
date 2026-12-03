import { z } from 'zod';

export const BACKUP_APP_NAME = 'MyFinance' as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;
export const RESTORE_CONFIRMATION_KEYWORD = 'PULIHKAN' as const;

const nullableString = z.string().nullable().optional();

const categoryRowSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  type: z.enum(['income', 'expense']),
  icon: z.string().optional(),
  color: z.string().optional(),
  is_system: z.boolean().optional(),
  is_archived: z.boolean().optional(),
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const accountRowSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  type: z.enum(['bank', 'ewallet', 'cash', 'investment', 'other']),
  institution: nullableString,
  initial_balance: z.number(),
  current_balance: z.number(),
  color: z.string().optional(),
  is_archived: z.boolean().optional(),
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const transactionRowSchema = z.object({
  id: z.string().uuid(),
  account_id: z.string().uuid(),
  destination_account_id: nullableString,
  category_id: nullableString,
  type: z.enum(['income', 'expense', 'transfer']),
  amount: z.number().positive(),
  transaction_date: z.string().min(10),
  description: z.string().min(1),
  notes: nullableString,
  transfer_group_id: nullableString,
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const budgetRowSchema = z.object({
  id: z.string().uuid(),
  category_id: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-\d{2}$/),
  limit_amount: z.number().positive(),
  alert_threshold_pct: z.number().min(50).max(100).optional(),
  notes: nullableString,
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const savingsGoalRowSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  goal_type: z.enum(['purchase', 'emergency_fund', 'savings']).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  status: z.enum(['active', 'completed', 'cancelled']).optional(),
  target_amount: z.number().positive(),
  allocated_amount: z.number().min(0).optional(),
  target_date: nullableString,
  linked_account_id: nullableString,
  realized_transaction_id: nullableString,
  color: z.string().optional(),
  notes: nullableString,
  completed_at: nullableString,
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const goalAllocationRowSchema = z.object({
  id: z.string().uuid(),
  goal_id: z.string().uuid(),
  direction: z.enum(['allocate', 'release']),
  amount: z.number().positive(),
  allocation_date: z.string().min(10),
  notes: nullableString,
  created_by: nullableString,
  created_at: nullableString,
}).passthrough();

const billRowSchema = z.object({
  id: z.string().uuid(),
  category_id: z.string().uuid(),
  default_account_id: nullableString,
  name: z.string().min(1),
  amount: z.number().positive(),
  paid_amount: z.number().min(0).optional(),
  due_date: z.string().min(10),
  frequency: z.enum(['once', 'monthly', 'quarterly', 'yearly']).optional(),
  auto_generate_next: z.boolean().optional(),
  status: z.enum(['unpaid', 'partially_paid', 'paid']).optional(),
  paid_at: nullableString,
  next_generated_bill_id: nullableString,
  notes: nullableString,
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const billPaymentRowSchema = z.object({
  id: z.string().uuid(),
  bill_id: z.string().uuid(),
  account_id: z.string().uuid(),
  transaction_id: nullableString,
  amount: z.number().positive(),
  payment_date: z.string().min(10),
  notes: nullableString,
  created_by: nullableString,
  created_at: nullableString,
}).passthrough();

const debtRowSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['payable', 'receivable']),
  counterparty_name: z.string().min(1),
  principal_amount: z.number().positive(),
  settled_amount: z.number().min(0).optional(),
  loan_date: nullableString,
  due_date: nullableString,
  status: z.enum(['open', 'partially_settled', 'settled']).optional(),
  disbursement_account_id: nullableString,
  record_cash_movement: z.boolean().optional(),
  settled_at: nullableString,
  description: z.string().min(1),
  notes: nullableString,
  created_by: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
}).passthrough();

const debtSettlementRowSchema = z.object({
  id: z.string().uuid(),
  debt_id: z.string().uuid(),
  account_id: z.string().uuid(),
  principal_amount: z.number().positive(),
  interest_fee_amount: z.number().min(0).optional(),
  interest_transaction_id: nullableString,
  settlement_date: z.string().min(10),
  notes: nullableString,
  created_by: nullableString,
  created_at: nullableString,
}).passthrough();

export const backupDataSchema = z.object({
  categories: z.array(categoryRowSchema),
  accounts: z.array(accountRowSchema),
  transactions: z.array(transactionRowSchema),
  budgets: z.array(budgetRowSchema),
  savings_goals: z.array(savingsGoalRowSchema),
  goal_allocations: z.array(goalAllocationRowSchema),
  bills: z.array(billRowSchema),
  bill_payments: z.array(billPaymentRowSchema),
  debts: z.array(debtRowSchema),
  debt_settlements: z.array(debtSettlementRowSchema),
});

export const backupCountsSchema = z.object({
  categories: z.number().int().min(0),
  accounts: z.number().int().min(0),
  transactions: z.number().int().min(0),
  budgets: z.number().int().min(0),
  savings_goals: z.number().int().min(0),
  goal_allocations: z.number().int().min(0),
  bills: z.number().int().min(0),
  bill_payments: z.number().int().min(0),
  debts: z.number().int().min(0),
  debt_settlements: z.number().int().min(0),
});

export const backupEnvelopeSchema = z.object({
  app: z.literal(BACKUP_APP_NAME),
  schema_version: z.literal(BACKUP_SCHEMA_VERSION),
  exported_at: z.string().min(10),
  exported_by: z.string().min(1),
  workspace: z.object({
    id: z.string().uuid(),
    name: z.string().min(1),
    currency: z.string().min(1),
    workspace_mode: z.enum(['personal', 'family']).optional(),
  }),
  counts: backupCountsSchema,
  checksum_sha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Format checksum SHA-256 tidak valid'),
  data: backupDataSchema,
});

export type BackupDataPayload = z.infer<typeof backupDataSchema>;
export type BackupCounts = z.infer<typeof backupCountsSchema>;
export type MyFinanceBackupEnvelope = z.infer<typeof backupEnvelopeSchema>;

/**
 * Deterministic JSON serializer (sorts object keys recursively)
 * so SHA-256 checksum is invariant to JSON key ordering.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`).join(',')}}`;
}

/**
 * Computes lowercase 64-char SHA-256 hex digest using Web Crypto API.
 */
export async function computeBackupChecksum(data: BackupDataPayload): Promise<string> {
  const canonical = canonicalJsonStringify(data);
  const bytes = new TextEncoder().encode(canonical);
  const digestBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function computeBackupCounts(data: BackupDataPayload): BackupCounts {
  return {
    categories: data.categories.length,
    accounts: data.accounts.length,
    transactions: data.transactions.length,
    budgets: data.budgets.length,
    savings_goals: data.savings_goals.length,
    goal_allocations: data.goal_allocations.length,
    bills: data.bills.length,
    bill_payments: data.bill_payments.length,
    debts: data.debts.length,
    debt_settlements: data.debt_settlements.length,
  };
}

export async function createSignedBackupEnvelope(params: {
  exportedBy: string;
  workspace: {
    id: string;
    name: string;
    currency: string;
    workspace_mode?: 'personal' | 'family';
  };
  data: BackupDataPayload;
}): Promise<MyFinanceBackupEnvelope> {
  const counts = computeBackupCounts(params.data);
  const checksum = await computeBackupChecksum(params.data);
  return {
    app: BACKUP_APP_NAME,
    schema_version: BACKUP_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    exported_by: params.exportedBy,
    workspace: {
      id: params.workspace.id,
      name: params.workspace.name,
      currency: params.workspace.currency || 'IDR',
      workspace_mode: params.workspace.workspace_mode || 'personal',
    },
    counts,
    checksum_sha256: checksum,
    data: params.data,
  };
}

export type BackupValidationResult =
  | { valid: true; backup: MyFinanceBackupEnvelope }
  | { valid: false; error: string };

/**
 * Parses raw JSON file content, validates full Zod schema, verifies counts,
 * and checks SHA-256 integrity checksum before allowing restore.
 */
export async function parseAndValidateBackupFile(
  rawJsonText: string
): Promise<BackupValidationResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return {
      valid: false,
      error: 'File bukan JSON yang valid atau rusak. Pastikan Anda memilih file .json hasil unduhan MyFinance.',
    };
  }

  const schemaResult = backupEnvelopeSchema.safeParse(parsed);
  if (!schemaResult.success) {
    const firstIssue = schemaResult.error.issues[0];
    const pathLabel = firstIssue?.path?.length ? ` (${firstIssue.path.join('.')})` : '';
    return {
      valid: false,
      error: `Skema file backup tidak valid${pathLabel}: ${firstIssue?.message || 'struktur tidak sesuai MyFinance v1.0'}.`,
    };
  }

  const backup = schemaResult.data;

  // Verifikasi integritas checksum SHA-256
  const actualChecksum = await computeBackupChecksum(backup.data);
  if (actualChecksum.toLowerCase() !== backup.checksum_sha256.toLowerCase()) {
    return {
      valid: false,
      error:
        'Verifikasi Checksum SHA-256 GAGAL! File backup telah diubah secara manual atau rusak sehingga ditolak demi keamanan data.',
    };
  }

  // Verifikasi konsistensi jumlah baris
  const actualCounts = computeBackupCounts(backup.data);
  const countKeys = Object.keys(actualCounts) as Array<keyof BackupCounts>;
  for (const key of countKeys) {
    if (backup.counts[key] !== actualCounts[key]) {
      return {
        valid: false,
        error: `Jumlah data pada tabel "${key}" tidak cocok dengan metadata backup.`,
      };
    }
  }

  return { valid: true, backup };
}
