import { supabase } from '@/lib/supabase/client';
import type { Database, AccountType, TransactionType } from '@/types/database.types';

export type Account = Database['public']['Tables']['accounts']['Row'];
export type TransactionRow = Database['public']['Tables']['transactions']['Row'];

export interface TransactionWithRelations extends TransactionRow {
  account?: { id: string; name: string; color: string; type: AccountType } | null;
  destination_account?: { id: string; name: string; color: string; type: AccountType } | null;
  category?: { id: string; name: string; color: string; icon: string; type: 'income' | 'expense' } | null;
  creator?: { id: string; full_name: string } | null;
}

export interface TransactionFilter {
  type?: TransactionType | 'all';
  accountId?: string;
  categoryId?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
}

export const ledgerService = {
  // === ACCOUNTS ===
  async getAccounts(familyId: string, includeArchived = false): Promise<Account[]> {
    let query = supabase
      .from('accounts')
      .select('*')
      .eq('family_id', familyId)
      .order('is_archived', { ascending: true })
      .order('type', { ascending: true })
      .order('name', { ascending: true });

    if (!includeArchived) {
      query = query.eq('is_archived', false);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data || []) as Account[];
  },

  async createAccount(params: {
    familyId: string;
    name: string;
    type: AccountType;
    initialBalance: number;
    institution?: string;
    color?: string;
  }) {
    const { data, error } = await supabase.rpc('create_account', {
      p_family_id: params.familyId,
      p_name: params.name,
      p_type: params.type,
      p_initial_balance: Math.round(params.initialBalance),
      p_institution: params.institution?.trim() || null,
      p_color: params.color || '#3B82F6',
    });
    if (error) throw error;
    return data as { status: string; account_id: string };
  },

  async updateAccount(params: {
    accountId: string;
    name: string;
    type: AccountType;
    institution?: string;
    color?: string;
    initialBalance?: number;
    currentBalance?: number;
  }) {
    const { data, error } = await supabase.rpc('update_account', {
      p_account_id: params.accountId,
      p_name: params.name,
      p_type: params.type,
      p_institution: params.institution?.trim() || null,
      p_color: params.color || '#3B82F6',
      p_initial_balance:
        typeof params.initialBalance === 'number' ? Math.round(params.initialBalance) : null,
      p_current_balance:
        typeof params.currentBalance === 'number' ? Math.round(params.currentBalance) : null,
    });
    if (error) throw error;
    return data as {
      status: string;
      account_id: string;
      initial_balance?: number;
      current_balance?: number;
    };
  },

  async getAccountUsage(familyId: string, accountId: string): Promise<{
    transactionCount: number;
    billPaymentCount: number;
    debtSettlementCount: number;
  }> {
    const safeCount = async (promise: PromiseLike<{ count: number | null; error: unknown }>) => {
      try {
        const res = await promise;
        return res.error ? 0 : res.count || 0;
      } catch {
        return 0;
      }
    };

    const [transactionCount, billPaymentCount, debtSettlementCount] = await Promise.all([
      safeCount(
        supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('family_id', familyId)
          .or(`account_id.eq.${accountId},destination_account_id.eq.${accountId}`)
      ),
      safeCount(
        supabase
          .from('bill_payments')
          .select('id', { count: 'exact', head: true })
          .eq('family_id', familyId)
          .eq('account_id', accountId)
      ),
      safeCount(
        supabase
          .from('debt_settlements')
          .select('id', { count: 'exact', head: true })
          .eq('family_id', familyId)
          .eq('account_id', accountId)
      ),
    ]);

    return { transactionCount, billPaymentCount, debtSettlementCount };
  },

  async deleteAccount(accountId: string, deleteLinkedData = false) {
    const { data, error } = await supabase.rpc('delete_account', {
      p_account_id: accountId,
      p_delete_linked_data: deleteLinkedData,
    });
    if (error) throw error;
    return data as {
      status: string;
      account_id: string;
      deleted_transactions: number;
      reverted_bill_payments: number;
      reverted_debt_settlements: number;
    };
  },

  async archiveAccount(accountId: string) {
    const { error } = await supabase.rpc('archive_account', {
      p_account_id: accountId,
    });
    if (error) throw error;
  },

  async unarchiveAccount(accountId: string) {
    const { error } = await supabase.rpc('unarchive_account', {
      p_account_id: accountId,
    });
    if (error) throw error;
  },

  // === TRANSACTIONS & TRANSFERS ===
  async getTransactions(
    familyId: string,
    filter?: TransactionFilter,
    limit = 200
  ): Promise<TransactionWithRelations[]> {
    let query = supabase
      .from('transactions')
      .select('*')
      .eq('family_id', familyId)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);

    if (filter?.type && filter.type !== 'all') {
      query = query.eq('type', filter.type);
    }
    if (filter?.accountId) {
      query = query.or(
        `account_id.eq.${filter.accountId},destination_account_id.eq.${filter.accountId}`
      );
    }
    if (filter?.categoryId) {
      query = query.eq('category_id', filter.categoryId);
    }
    if (filter?.startDate) {
      query = query.gte('transaction_date', filter.startDate);
    }
    if (filter?.endDate) {
      query = query.lte('transaction_date', filter.endDate);
    }
    if (filter?.search && filter.search.trim().length > 0) {
      query = query.ilike('description', `%${filter.search.trim()}%`);
    }

    const [txRes, accRes, catRes, memRes] = await Promise.all([
      query,
      supabase.from('accounts').select('id, name, color, type').eq('family_id', familyId),
      supabase.from('categories').select('id, name, color, icon, type').eq('family_id', familyId),
      supabase
        .from('family_members')
        .select('user_id, profiles(id, full_name)')
        .eq('family_id', familyId),
    ]);

    if (txRes.error) throw txRes.error;

    const accountMap = new Map(
      (accRes.data || []).map((a) => [a.id, a as { id: string; name: string; color: string; type: AccountType }])
    );
    const categoryMap = new Map(
      (catRes.data || []).map((c) => [
        c.id,
        c as { id: string; name: string; color: string; icon: string; type: 'income' | 'expense' },
      ])
    );
    const creatorMap = new Map<string, { id: string; full_name: string }>();
    for (const m of memRes.data || []) {
      const p = (m as any).profiles;
      if (p?.id) {
        creatorMap.set(m.user_id, { id: p.id, full_name: p.full_name });
      }
    }

    return ((txRes.data || []) as TransactionRow[]).map((tx) => ({
      ...tx,
      account: accountMap.get(tx.account_id) || null,
      destination_account: tx.destination_account_id
        ? accountMap.get(tx.destination_account_id) || null
        : null,
      category: tx.category_id ? categoryMap.get(tx.category_id) || null : null,
      creator: tx.created_by ? creatorMap.get(tx.created_by) || null : null,
    }));
  },

  async createTransaction(params: {
    familyId: string;
    accountId: string;
    categoryId: string;
    type: 'income' | 'expense';
    amount: number;
    transactionDate: string;
    description: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('create_transaction', {
      p_family_id: params.familyId,
      p_account_id: params.accountId,
      p_category_id: params.categoryId,
      p_type: params.type,
      p_amount: Math.round(params.amount),
      p_transaction_date: params.transactionDate,
      p_description: params.description,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; transaction_id: string };
  },

  async createTransfer(params: {
    familyId: string;
    fromAccountId: string;
    toAccountId: string;
    amount: number;
    transactionDate: string;
    description?: string;
    notes?: string;
    adminFee?: number;
  }) {
    const { data, error } = await supabase.rpc('create_transfer', {
      p_family_id: params.familyId,
      p_from_account_id: params.fromAccountId,
      p_to_account_id: params.toAccountId,
      p_amount: Math.round(params.amount),
      p_transaction_date: params.transactionDate,
      p_description: params.description?.trim() || 'Transfer Antar Akun',
      p_notes: params.notes?.trim() || null,
      p_admin_fee: Math.round(params.adminFee || 0),
    });
    if (error) throw error;
    return data as {
      status: string;
      transfer_id: string;
      fee_transaction_id: string | null;
      transfer_group_id: string;
    };
  },

  async updateTransaction(params: {
    transactionId: string;
    accountId: string;
    categoryId: string | null;
    amount: number;
    transactionDate: string;
    description: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('update_transaction', {
      p_transaction_id: params.transactionId,
      p_account_id: params.accountId,
      p_category_id: params.categoryId,
      p_amount: Math.round(params.amount),
      p_transaction_date: params.transactionDate,
      p_description: params.description,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; transaction_id: string };
  },

  async deleteTransaction(transactionId: string) {
    const { error } = await supabase.rpc('delete_transaction', {
      p_transaction_id: transactionId,
    });
    if (error) throw error;
  },
};
