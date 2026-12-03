import { describe, it, expect } from 'vitest';
import {
  canonicalJsonStringify,
  computeBackupChecksum,
  createSignedBackupEnvelope,
  parseAndValidateBackupFile,
  type BackupDataPayload,
} from '@/lib/backup/schema';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const CAT_ID = '22222222-2222-4222-8222-222222222222';
const ACC_ID = '33333333-3333-4333-8333-333333333333';
const TX_ID = '44444444-4444-4444-8444-444444444444';

function makeSampleData(): BackupDataPayload {
  return {
    categories: [
      {
        id: CAT_ID,
        name: 'Makanan & Minuman',
        type: 'expense',
        icon: 'utensils',
        color: '#EF4444',
        is_system: true,
        is_archived: false,
      },
    ],
    accounts: [
      {
        id: ACC_ID,
        name: 'Bank BRI',
        type: 'bank',
        institution: 'BRI',
        initial_balance: 1_000_000,
        current_balance: 950_000,
        color: '#3B82F6',
        is_archived: false,
      },
    ],
    transactions: [
      {
        id: TX_ID,
        account_id: ACC_ID,
        destination_account_id: null,
        category_id: CAT_ID,
        type: 'expense',
        amount: 50_000,
        transaction_date: '2026-12-03',
        description: 'Makan Siang',
        notes: 'Nasi Padang',
        transfer_group_id: null,
      },
    ],
    budgets: [],
    savings_goals: [],
    goal_allocations: [],
    bills: [],
    bill_payments: [],
    debts: [],
    debt_settlements: [],
  };
}

describe('Phase 8 Backup & Restore Schema + SHA-256 Checksum', () => {
  it('canonicalJsonStringify is deterministic regardless of key insertion order', () => {
    const a = { z: 1, a: { d: 4, c: 3 }, m: [2, 1] };
    const b = { m: [2, 1], a: { c: 3, d: 4 }, z: 1 };
    expect(canonicalJsonStringify(a)).toBe(canonicalJsonStringify(b));
  });

  it('creates a signed SHA-256 backup envelope and validates it successfully', async () => {
    const envelope = await createSignedBackupEnvelope({
      exportedBy: 'Riki Teguh Maulana',
      workspace: {
        id: WORKSPACE_ID,
        name: 'Keluarga Riki Teguh Maulana',
        currency: 'IDR',
        workspace_mode: 'family',
      },
      data: makeSampleData(),
    });

    expect(envelope.checksum_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(envelope.counts.accounts).toBe(1);
    expect(envelope.counts.transactions).toBe(1);

    const validated = await parseAndValidateBackupFile(JSON.stringify(envelope, null, 2));
    expect(validated.valid).toBe(true);
    if (validated.valid) {
      expect(validated.backup.workspace.name).toBe('Keluarga Riki Teguh Maulana');
      expect(validated.backup.data.transactions[0]?.amount).toBe(50_000);
    }
  });

  it('rejects tampered backup files when even 1 Rupiah is altered (SHA-256 mismatch)', async () => {
    const envelope = await createSignedBackupEnvelope({
      exportedBy: 'Riki',
      workspace: { id: WORKSPACE_ID, name: 'Keuangan Pribadi', currency: 'IDR' },
      data: makeSampleData(),
    });

    // Tamper 1 Rupiah in the JSON without recomputing checksum
    const tampered = structuredClone(envelope);
    tampered.data.transactions[0]!.amount = 50_001;

    const result = await parseAndValidateBackupFile(JSON.stringify(tampered));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('SHA-256');
    }
  });

  it('rejects invalid JSON, wrong app/version, or mismatched row counts', async () => {
    const badJson = await parseAndValidateBackupFile('{not valid json');
    expect(badJson.valid).toBe(false);

    const wrongApp = await parseAndValidateBackupFile(
      JSON.stringify({ app: 'OtherApp', schema_version: 1 })
    );
    expect(wrongApp.valid).toBe(false);

    const data = makeSampleData();
    const checksum = await computeBackupChecksum(data);
    const badCounts = await parseAndValidateBackupFile(
      JSON.stringify({
        app: 'MyFinance',
        schema_version: 1,
        exported_at: '2026-12-03T10:00:00.000Z',
        exported_by: 'Riki',
        workspace: { id: WORKSPACE_ID, name: 'Test', currency: 'IDR' },
        counts: {
          categories: 99, // mismatched!
          accounts: 1,
          transactions: 1,
          budgets: 0,
          savings_goals: 0,
          goal_allocations: 0,
          bills: 0,
          bill_payments: 0,
          debts: 0,
          debt_settlements: 0,
        },
        checksum_sha256: checksum,
        data,
      })
    );
    expect(badCounts.valid).toBe(false);
    if (!badCounts.valid) {
      expect(badCounts.error).toContain('categories');
    }
  });
});
