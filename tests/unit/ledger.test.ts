import { describe, it, expect } from 'vitest';
import {
  computeLedgerSummary,
  computeTotalBalance,
  canMutateTransaction,
  resolveCreatorRole,
} from '@/lib/ledger/math';

describe('Phase 2 Ledger Math & Business Rules', () => {
  it('computes income, expense, and netCashFlow while strictly excluding transfers', () => {
    const summary = computeLedgerSummary([
      { type: 'income', amount: 15000000 },
      { type: 'expense', amount: 3500000 },
      { type: 'expense', amount: 1500000 },
      { type: 'transfer', amount: 5000000 },
    ]);

    expect(summary.totalIncome).toBe(15000000);
    expect(summary.totalExpense).toBe(5000000);
    expect(summary.netCashFlow).toBe(10000000);
    expect(summary.totalTransferVolume).toBe(5000000);
    expect(summary.incomeCount).toBe(1);
    expect(summary.expenseCount).toBe(2);
    expect(summary.transferCount).toBe(1);
  });

  it('computes exact total liquid balance including negative balances without float drift', () => {
    const total = computeTotalBalance([10000000, 2500000, -500000, 0]);
    expect(total).toBe(12000000);
  });

  it('enforces 3-tier Household Hierarchy (Owner=Bapak, Admin=Ibu, Member=Anak)', () => {
    const members = [
      { user_id: 'user-owner', role: 'owner' as const },
      { user_id: 'user-admin', role: 'admin' as const },
      { user_id: 'user-member-1', role: 'member' as const },
      { user_id: 'user-member-2', role: 'member' as const },
    ];

    expect(resolveCreatorRole(members, 'user-owner')).toBe('owner');
    expect(resolveCreatorRole(members, 'user-admin')).toBe('admin');
    expect(resolveCreatorRole(members, 'user-member-1')).toBe('member');
    expect(resolveCreatorRole(members, null)).toBeNull();

    // Owner (Bapak): Full access over Owner, Admin, and Member records
    expect(
      canMutateTransaction({
        role: 'owner',
        currentUserId: 'user-owner',
        createdBy: 'user-owner',
        creatorRole: resolveCreatorRole(members, 'user-owner'),
        familyStatus: 'active',
      })
    ).toBe(true);

    expect(
      canMutateTransaction({
        role: 'owner',
        currentUserId: 'user-owner',
        createdBy: 'user-admin',
        creatorRole: resolveCreatorRole(members, 'user-admin'),
        familyStatus: 'active',
      })
    ).toBe(true);

    expect(
      canMutateTransaction({
        role: 'owner',
        currentUserId: 'user-owner',
        createdBy: 'user-member-1',
        creatorRole: resolveCreatorRole(members, 'user-member-1'),
        familyStatus: 'active',
      })
    ).toBe(true);

    // Admin (Ibu): Can mutate Admin & Member records, CANNOT mutate Owner records
    expect(
      canMutateTransaction({
        role: 'admin',
        currentUserId: 'user-admin',
        createdBy: 'user-admin',
        creatorRole: resolveCreatorRole(members, 'user-admin'),
        familyStatus: 'active',
      })
    ).toBe(true);

    expect(
      canMutateTransaction({
        role: 'admin',
        currentUserId: 'user-admin',
        createdBy: 'user-member-1',
        creatorRole: resolveCreatorRole(members, 'user-member-1'),
        familyStatus: 'active',
      })
    ).toBe(true);

    expect(
      canMutateTransaction({
        role: 'admin',
        currentUserId: 'user-admin',
        createdBy: 'user-owner',
        creatorRole: resolveCreatorRole(members, 'user-owner'),
        familyStatus: 'active',
      })
    ).toBe(false);

    // Member (Anak): Can ONLY mutate their own records, NEVER Owner/Admin/other Member
    expect(
      canMutateTransaction({
        role: 'member',
        currentUserId: 'user-member-1',
        createdBy: 'user-member-1',
        creatorRole: resolveCreatorRole(members, 'user-member-1'),
        familyStatus: 'active',
      })
    ).toBe(true);

    expect(
      canMutateTransaction({
        role: 'member',
        currentUserId: 'user-member-1',
        createdBy: 'user-owner',
        creatorRole: resolveCreatorRole(members, 'user-owner'),
        familyStatus: 'active',
      })
    ).toBe(false);

    expect(
      canMutateTransaction({
        role: 'member',
        currentUserId: 'user-member-1',
        createdBy: 'user-admin',
        creatorRole: resolveCreatorRole(members, 'user-admin'),
        familyStatus: 'active',
      })
    ).toBe(false);

    expect(
      canMutateTransaction({
        role: 'member',
        currentUserId: 'user-member-1',
        createdBy: 'user-member-2',
        creatorRole: resolveCreatorRole(members, 'user-member-2'),
        familyStatus: 'active',
      })
    ).toBe(false);
  });

  it('blocks all mutations when family is archived or permanently_archived', () => {
    expect(
      canMutateTransaction({
        role: 'owner',
        currentUserId: 'user-owner',
        createdBy: 'user-owner',
        familyStatus: 'archived',
      })
    ).toBe(false);

    expect(
      canMutateTransaction({
        role: 'owner',
        currentUserId: 'user-owner',
        createdBy: 'user-owner',
        familyStatus: 'permanently_archived',
      })
    ).toBe(false);
  });
});
