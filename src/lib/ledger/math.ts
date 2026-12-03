import Decimal from 'decimal.js-light';
import type { FamilyRole, TransactionType } from '@/types/database.types';

export interface LedgerFlowItem {
  type: TransactionType;
  amount: number | string;
}

export interface LedgerSummary {
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  totalTransferVolume: number;
  incomeCount: number;
  expenseCount: number;
  transferCount: number;
}

/**
 * Computes exact whole-Rupiah cashflow summary using Decimal arithmetic (never floating-point).
 * Business Rule: Transfers are strictly EXCLUDED from income, expense, and netCashFlow.
 */
export function computeLedgerSummary(items: LedgerFlowItem[]): LedgerSummary {
  let income = new Decimal(0);
  let expense = new Decimal(0);
  let transferVol = new Decimal(0);
  let incomeCount = 0;
  let expenseCount = 0;
  let transferCount = 0;

  for (const item of items) {
    const val = new Decimal(item.amount || 0);
    if (item.type === 'income') {
      income = income.plus(val);
      incomeCount++;
    } else if (item.type === 'expense') {
      expense = expense.plus(val);
      expenseCount++;
    } else if (item.type === 'transfer') {
      transferVol = transferVol.plus(val);
      transferCount++;
    }
  }

  return {
    totalIncome: income.toNumber(),
    totalExpense: expense.toNumber(),
    netCashFlow: income.minus(expense).toNumber(),
    totalTransferVolume: transferVol.toNumber(),
    incomeCount,
    expenseCount,
    transferCount,
  };
}

/**
 * Computes exact sum of liquid balances across active accounts using Decimal arithmetic.
 */
export function computeTotalBalance(balances: Array<number | string>): number {
  let total = new Decimal(0);
  for (const b of balances) {
    total = total.plus(new Decimal(b || 0));
  }
  return total.toNumber();
}

/**
 * 3-Tier Household Permission Guard (Frontend mirror of PostgreSQL can_manage_family_record):
 * - Archived / permanently_archived workspaces allow NO mutations.
 * - Owner (Bapak): Full access — can edit/delete ALL records (Owner, Admin, Member).
 * - Admin (Ibu): Can view ALL, edit/delete Admin's own & Member's records; CANNOT edit/delete Owner's records.
 * - Member (Anak): Can view & edit/delete ONLY their OWN records (createdBy === currentUserId).
 */
export function canMutateTransaction(params: {
  role: FamilyRole | null;
  currentUserId: string | null | undefined;
  createdBy: string | null | undefined;
  familyStatus: string | null | undefined;
  creatorRole?: FamilyRole | null;
}): boolean {
  const { role, currentUserId, createdBy, familyStatus, creatorRole } = params;
  if (!role || !currentUserId || familyStatus !== 'active') return false;
  if (role === 'owner') return true;
  if (role === 'member') return createdBy === currentUserId;
  if (role === 'admin') {
    if (createdBy === currentUserId) return true;
    if (creatorRole === 'owner') return false;
    return true;
  }
  return false;
}

/**
 * Resolves a creator's FamilyRole from the active workspace's members list.
 */
export function resolveCreatorRole(
  members: Array<{ user_id: string; role: FamilyRole }>,
  createdBy: string | null | undefined
): FamilyRole | null {
  if (!createdBy) return null;
  return members.find((m) => m.user_id === createdBy)?.role ?? null;
}
