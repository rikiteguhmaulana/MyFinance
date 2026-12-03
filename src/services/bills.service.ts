import { supabase } from '@/lib/supabase/client';
import type { Database, BillFrequency } from '@/types/database.types';
import { evaluateBill, type BillEvaluation } from '@/lib/bills/math';
import { getTodayJakartaString } from '@/lib/formatters/date';

export type BillRow = Database['public']['Tables']['bills']['Row'];
export type BillPaymentRow = Database['public']['Tables']['bill_payments']['Row'];

export interface BillWithEvaluation extends BillRow {
  category: { id: string; name: string; color: string } | null;
  default_account: { id: string; name: string; color: string } | null;
  evaluation: BillEvaluation;
}

export interface BillPaymentWithAccount extends BillPaymentRow {
  account: { id: string; name: string } | null;
}

export const billsService = {
  async getBills(familyId: string): Promise<BillWithEvaluation[]> {
    const todayStr = getTodayJakartaString();
    const [billsRes, catsRes, accRes] = await Promise.all([
      supabase
        .from('bills')
        .select('*')
        .eq('family_id', familyId)
        .order('due_date', { ascending: true })
        .order('created_at', { ascending: false }),
      supabase.from('categories').select('id, name, color').eq('family_id', familyId),
      supabase.from('accounts').select('id, name, color').eq('family_id', familyId),
    ]);

    if (billsRes.error) throw billsRes.error;

    const catMap = new Map((catsRes.data || []).map((c) => [c.id, c]));
    const accMap = new Map((accRes.data || []).map((a) => [a.id, a]));

    const items: BillWithEvaluation[] = ((billsRes.data || []) as BillRow[]).map((b) => ({
      ...b,
      category: catMap.get(b.category_id) || null,
      default_account: b.default_account_id ? accMap.get(b.default_account_id) || null : null,
      evaluation: evaluateBill({
        amount: b.amount,
        paidAmount: b.paid_amount,
        status: b.status,
        dueDate: b.due_date,
        todayStr,
      }),
    }));

    // Unpaid/partially_paid first sorted by due_date ASC; paid last sorted by due_date DESC
    items.sort((a, b) => {
      const aPaid = a.status === 'paid' ? 1 : 0;
      const bPaid = b.status === 'paid' ? 1 : 0;
      if (aPaid !== bPaid) return aPaid - bPaid;
      if (aPaid === 0) return a.due_date.localeCompare(b.due_date);
      return b.due_date.localeCompare(a.due_date);
    });

    return items;
  },

  async getBillPayments(familyId: string, billId: string): Promise<BillPaymentWithAccount[]> {
    const [payRes, accRes] = await Promise.all([
      supabase
        .from('bill_payments')
        .select('*')
        .eq('family_id', familyId)
        .eq('bill_id', billId)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('accounts').select('id, name').eq('family_id', familyId),
    ]);

    if (payRes.error) throw payRes.error;
    const accMap = new Map((accRes.data || []).map((a) => [a.id, a]));

    return ((payRes.data || []) as BillPaymentRow[]).map((p) => ({
      ...p,
      account: accMap.get(p.account_id) || null,
    }));
  },

  async createBill(params: {
    familyId: string;
    name: string;
    categoryId: string;
    amount: number;
    dueDate: string;
    frequency: BillFrequency;
    autoGenerateNext: boolean;
    defaultAccountId?: string | null;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('create_bill', {
      p_family_id: params.familyId,
      p_name: params.name,
      p_category_id: params.categoryId,
      p_amount: Math.round(params.amount),
      p_due_date: params.dueDate,
      p_frequency: params.frequency,
      p_auto_generate_next: params.autoGenerateNext,
      p_default_account_id: params.defaultAccountId || null,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; bill_id: string };
  },

  async updateBill(params: {
    billId: string;
    name: string;
    categoryId: string;
    amount: number;
    dueDate: string;
    frequency: BillFrequency;
    autoGenerateNext: boolean;
    defaultAccountId?: string | null;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('update_bill', {
      p_bill_id: params.billId,
      p_name: params.name,
      p_category_id: params.categoryId,
      p_amount: Math.round(params.amount),
      p_due_date: params.dueDate,
      p_frequency: params.frequency,
      p_auto_generate_next: params.autoGenerateNext,
      p_default_account_id: params.defaultAccountId || null,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; bill_id: string };
  },

  async payBill(params: {
    billId: string;
    accountId: string;
    amount: number;
    paymentDate: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('pay_bill', {
      p_bill_id: params.billId,
      p_account_id: params.accountId,
      p_amount: Math.round(params.amount),
      p_payment_date: params.paymentDate,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as {
      status: string;
      payment_id: string;
      transaction_id: string;
      next_bill_id: string | null;
    };
  },

  async deleteBill(billId: string) {
    const { error } = await supabase.rpc('delete_bill', {
      p_bill_id: billId,
    });
    if (error) throw error;
  },
};
