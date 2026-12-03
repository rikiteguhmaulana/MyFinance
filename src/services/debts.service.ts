import { supabase } from '@/lib/supabase/client';
import type { Database, DebtType } from '@/types/database.types';
import { evaluateDebt, type DebtEvaluation } from '@/lib/debts/math';
import { getTodayJakartaString } from '@/lib/formatters/date';

export type DebtRow = Database['public']['Tables']['debts']['Row'];
export type DebtSettlementRow = Database['public']['Tables']['debt_settlements']['Row'];

export interface DebtWithEvaluation extends DebtRow {
  disbursement_account: { id: string; name: string; color: string } | null;
  evaluation: DebtEvaluation;
}

export interface DebtSettlementWithAccount extends DebtSettlementRow {
  account: { id: string; name: string } | null;
}

export const debtsService = {
  async getDebts(familyId: string): Promise<DebtWithEvaluation[]> {
    const todayStr = getTodayJakartaString();
    const [debtsRes, accRes] = await Promise.all([
      supabase
        .from('debts')
        .select('*')
        .eq('family_id', familyId)
        .order('created_at', { ascending: false }),
      supabase.from('accounts').select('id, name, color').eq('family_id', familyId),
    ]);

    if (debtsRes.error) throw debtsRes.error;

    const accMap = new Map((accRes.data || []).map((a) => [a.id, a]));

    const items: DebtWithEvaluation[] = ((debtsRes.data || []) as DebtRow[]).map((d) => ({
      ...d,
      loan_date: d.loan_date || d.created_at.slice(0, 10),
      disbursement_account: d.disbursement_account_id
        ? accMap.get(d.disbursement_account_id) || null
        : null,
      evaluation: evaluateDebt({
        principalAmount: d.principal_amount,
        settledAmount: d.settled_amount,
        status: d.status,
        dueDate: d.due_date,
        todayStr,
      }),
    }));

    // Open / partially_settled first sorted by due_date ASC (nulls last), then loan_date DESC; settled last
    items.sort((a, b) => {
      const aSettled = a.status === 'settled' ? 1 : 0;
      const bSettled = b.status === 'settled' ? 1 : 0;
      if (aSettled !== bSettled) return aSettled - bSettled;
      if (aSettled === 0) {
        if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
        if (a.due_date && !b.due_date) return -1;
        if (!a.due_date && b.due_date) return 1;
        return b.loan_date.localeCompare(a.loan_date);
      }
      return b.updated_at.localeCompare(a.updated_at);
    });

    return items;
  },

  async getDebtSettlements(
    familyId: string,
    debtId: string
  ): Promise<DebtSettlementWithAccount[]> {
    const [settleRes, accRes] = await Promise.all([
      supabase
        .from('debt_settlements')
        .select('*')
        .eq('family_id', familyId)
        .eq('debt_id', debtId)
        .order('settlement_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('accounts').select('id, name').eq('family_id', familyId),
    ]);

    if (settleRes.error) throw settleRes.error;
    const accMap = new Map((accRes.data || []).map((a) => [a.id, a]));

    return ((settleRes.data || []) as DebtSettlementRow[]).map((s) => ({
      ...s,
      account: accMap.get(s.account_id) || null,
    }));
  },

  async createDebt(params: {
    familyId: string;
    type: DebtType;
    counterpartyName: string;
    principalAmount: number;
    description: string;
    loanDate: string;
    dueDate?: string | null;
    recordCashMovement: boolean;
    disbursementAccountId?: string | null;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('create_debt', {
      p_family_id: params.familyId,
      p_type: params.type,
      p_counterparty_name: params.counterpartyName,
      p_principal_amount: Math.round(params.principalAmount),
      p_description: params.description,
      p_loan_date: params.loanDate,
      p_due_date: params.dueDate || null,
      p_record_cash_movement: params.recordCashMovement,
      p_disbursement_account_id: params.recordCashMovement
        ? params.disbursementAccountId || null
        : null,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; debt_id: string };
  },

  async updateDebt(params: {
    debtId: string;
    counterpartyName: string;
    description: string;
    principalAmount: number;
    loanDate: string;
    dueDate?: string | null;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('update_debt', {
      p_debt_id: params.debtId,
      p_counterparty_name: params.counterpartyName,
      p_description: params.description,
      p_principal_amount: Math.round(params.principalAmount),
      p_loan_date: params.loanDate,
      p_due_date: params.dueDate || null,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as {
      status: string;
      debt_id: string;
      principal_amount?: number;
      debt_status?: string;
    };
  },

  async recordSettlement(params: {
    debtId: string;
    accountId: string;
    principalAmount: number;
    interestFeeAmount?: number;
    settlementDate: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('record_debt_settlement', {
      p_debt_id: params.debtId,
      p_account_id: params.accountId,
      p_principal_amount: Math.round(params.principalAmount),
      p_interest_fee_amount: Math.round(params.interestFeeAmount || 0),
      p_settlement_date: params.settlementDate,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as {
      status: string;
      settlement_id: string;
      interest_transaction_id: string | null;
    };
  },

  async deleteDebt(debtId: string) {
    const { data, error } = await supabase.rpc('delete_debt', {
      p_debt_id: debtId,
    });
    if (error) throw error;
    return (data || {
      status: 'DEBT_DELETED',
      debt_id: debtId,
      reverted_settlements: 0,
      deleted_interest_transactions: 0,
    }) as {
      status: string;
      debt_id: string;
      reverted_settlements: number;
      deleted_interest_transactions: number;
    };
  },

  async deleteSettlement(settlementId: string) {
    const { data, error } = await supabase.rpc('delete_debt_settlement', {
      p_settlement_id: settlementId,
    });
    if (error) throw error;
    return data as {
      status: string;
      debt_id: string;
      new_settled_amount: number;
      new_debt_status: string;
    };
  },
};
