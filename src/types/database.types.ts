export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type LifecycleStatus = 'active' | 'archived' | 'permanently_archived';
export type WorkspaceMode = 'personal' | 'family';
export type FamilyRole = 'owner' | 'admin' | 'member';
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';
export type CategoryType = 'income' | 'expense';
export type AccountType = 'bank' | 'ewallet' | 'cash' | 'investment' | 'other';
export type TransactionType = 'income' | 'expense' | 'transfer';
export type GoalType = 'purchase' | 'emergency_fund' | 'savings';
export type GoalPriority = 'low' | 'medium' | 'high';
export type GoalStatus = 'active' | 'completed' | 'cancelled';
export type AllocationDirection = 'allocate' | 'release';
export type BillFrequency = 'once' | 'monthly' | 'quarterly' | 'yearly';
export type BillStatus = 'unpaid' | 'partially_paid' | 'paid';
export type DebtType = 'payable' | 'receivable';
export type DebtStatus = 'open' | 'partially_settled' | 'settled';

export interface Database {
  public: {
    Tables: {
      families: {
        Row: {
          id: string;
          name: string;
          currency: string;
          lifecycle_status: LifecycleStatus;
          workspace_mode: WorkspaceMode;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          currency?: string;
          lifecycle_status?: LifecycleStatus;
          workspace_mode?: WorkspaceMode;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          currency?: string;
          lifecycle_status?: LifecycleStatus;
          workspace_mode?: WorkspaceMode;
          created_at?: string;
          updated_at?: string;
        };
      };
      profiles: {
        Row: {
          id: string;
          full_name: string;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      user_settings: {
        Row: {
          user_id: string;
          active_family_id: string | null;
          theme: 'light' | 'dark' | 'system';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          active_family_id?: string | null;
          theme?: 'light' | 'dark' | 'system';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          active_family_id?: string | null;
          theme?: 'light' | 'dark' | 'system';
          created_at?: string;
          updated_at?: string;
        };
      };
      family_members: {
        Row: {
          id: string;
          family_id: string;
          user_id: string;
          role: FamilyRole;
          joined_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          user_id: string;
          role: FamilyRole;
          joined_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          user_id?: string;
          role?: FamilyRole;
          joined_at?: string;
        };
      };
      family_invitations: {
        Row: {
          id: string;
          family_id: string;
          email: string;
          role: 'admin' | 'member';
          token_hash: string;
          status: InvitationStatus;
          expires_at: string;
          invited_by: string | null;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          email: string;
          role: 'admin' | 'member';
          token_hash: string;
          status?: InvitationStatus;
          expires_at: string;
          invited_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          email?: string;
          role?: 'admin' | 'member';
          token_hash?: string;
          status?: InvitationStatus;
          expires_at?: string;
          invited_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
      };
      categories: {
        Row: {
          id: string;
          family_id: string;
          name: string;
          type: CategoryType;
          icon: string;
          color: string;
          is_system: boolean;
          is_archived: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          name: string;
          type: CategoryType;
          icon: string;
          color: string;
          is_system?: boolean;
          is_archived?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          name?: string;
          type?: CategoryType;
          icon?: string;
          color?: string;
          is_system?: boolean;
          is_archived?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      accounts: {
        Row: {
          id: string;
          family_id: string;
          name: string;
          type: AccountType;
          institution: string | null;
          initial_balance: number;
          current_balance: number;
          color: string;
          is_archived: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          name: string;
          type: AccountType;
          institution?: string | null;
          initial_balance?: number;
          current_balance?: number;
          color?: string;
          is_archived?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          name?: string;
          type?: AccountType;
          institution?: string | null;
          initial_balance?: number;
          current_balance?: number;
          color?: string;
          is_archived?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      transactions: {
        Row: {
          id: string;
          family_id: string;
          account_id: string;
          destination_account_id: string | null;
          category_id: string | null;
          type: TransactionType;
          amount: number;
          transaction_date: string;
          description: string;
          notes: string | null;
          transfer_group_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          account_id: string;
          destination_account_id?: string | null;
          category_id?: string | null;
          type: TransactionType;
          amount: number;
          transaction_date: string;
          description: string;
          notes?: string | null;
          transfer_group_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          account_id?: string;
          destination_account_id?: string | null;
          category_id?: string | null;
          type?: TransactionType;
          amount?: number;
          transaction_date?: string;
          description?: string;
          notes?: string | null;
          transfer_group_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      budgets: {
        Row: {
          id: string;
          family_id: string;
          category_id: string;
          period_month: string;
          limit_amount: number;
          alert_threshold_pct: number;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          category_id: string;
          period_month: string;
          limit_amount: number;
          alert_threshold_pct?: number;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          category_id?: string;
          period_month?: string;
          limit_amount?: number;
          alert_threshold_pct?: number;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      savings_goals: {
        Row: {
          id: string;
          family_id: string;
          name: string;
          goal_type: GoalType;
          priority: GoalPriority;
          status: GoalStatus;
          target_amount: number;
          allocated_amount: number;
          target_date: string | null;
          linked_account_id: string | null;
          realized_transaction_id: string | null;
          color: string;
          notes: string | null;
          completed_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          name: string;
          goal_type?: GoalType;
          priority?: GoalPriority;
          status?: GoalStatus;
          target_amount: number;
          allocated_amount?: number;
          target_date?: string | null;
          linked_account_id?: string | null;
          realized_transaction_id?: string | null;
          color?: string;
          notes?: string | null;
          completed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          name?: string;
          goal_type?: GoalType;
          priority?: GoalPriority;
          status?: GoalStatus;
          target_amount?: number;
          allocated_amount?: number;
          target_date?: string | null;
          linked_account_id?: string | null;
          realized_transaction_id?: string | null;
          color?: string;
          notes?: string | null;
          completed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      goal_allocations: {
        Row: {
          id: string;
          family_id: string;
          goal_id: string;
          direction: AllocationDirection;
          amount: number;
          allocation_date: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          goal_id: string;
          direction: AllocationDirection;
          amount: number;
          allocation_date: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          goal_id?: string;
          direction?: AllocationDirection;
          amount?: number;
          allocation_date?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
      };
      bills: {
        Row: {
          id: string;
          family_id: string;
          category_id: string;
          default_account_id: string | null;
          name: string;
          amount: number;
          paid_amount: number;
          due_date: string;
          frequency: BillFrequency;
          auto_generate_next: boolean;
          status: BillStatus;
          paid_at: string | null;
          next_generated_bill_id: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          category_id: string;
          default_account_id?: string | null;
          name: string;
          amount: number;
          paid_amount?: number;
          due_date: string;
          frequency?: BillFrequency;
          auto_generate_next?: boolean;
          status?: BillStatus;
          paid_at?: string | null;
          next_generated_bill_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          category_id?: string;
          default_account_id?: string | null;
          name?: string;
          amount?: number;
          paid_amount?: number;
          due_date?: string;
          frequency?: BillFrequency;
          auto_generate_next?: boolean;
          status?: BillStatus;
          paid_at?: string | null;
          next_generated_bill_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      bill_payments: {
        Row: {
          id: string;
          family_id: string;
          bill_id: string;
          account_id: string;
          transaction_id: string | null;
          amount: number;
          payment_date: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          bill_id: string;
          account_id: string;
          transaction_id?: string | null;
          amount: number;
          payment_date: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          bill_id?: string;
          account_id?: string;
          transaction_id?: string | null;
          amount?: number;
          payment_date?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
      };
      debts: {
        Row: {
          id: string;
          family_id: string;
          type: DebtType;
          counterparty_name: string;
          principal_amount: number;
          settled_amount: number;
          loan_date: string;
          due_date: string | null;
          status: DebtStatus;
          disbursement_account_id: string | null;
          record_cash_movement: boolean;
          settled_at: string | null;
          description: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          type: DebtType;
          counterparty_name: string;
          principal_amount: number;
          settled_amount?: number;
          loan_date?: string;
          due_date?: string | null;
          status?: DebtStatus;
          disbursement_account_id?: string | null;
          record_cash_movement?: boolean;
          settled_at?: string | null;
          description: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          type?: DebtType;
          counterparty_name?: string;
          principal_amount?: number;
          settled_amount?: number;
          loan_date?: string;
          due_date?: string | null;
          status?: DebtStatus;
          disbursement_account_id?: string | null;
          record_cash_movement?: boolean;
          settled_at?: string | null;
          description?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      debt_settlements: {
        Row: {
          id: string;
          family_id: string;
          debt_id: string;
          account_id: string;
          principal_amount: number;
          interest_fee_amount: number;
          interest_transaction_id: string | null;
          settlement_date: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          family_id: string;
          debt_id: string;
          account_id: string;
          principal_amount: number;
          interest_fee_amount?: number;
          interest_transaction_id?: string | null;
          settlement_date: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          family_id?: string;
          debt_id?: string;
          account_id?: string;
          principal_amount?: number;
          interest_fee_amount?: number;
          interest_transaction_id?: string | null;
          settlement_date?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
      };
    };
    Views: {
      v_family_invitations: {
        Row: {
          id: string;
          family_id: string;
          email: string;
          role: 'admin' | 'member';
          status: InvitationStatus;
          expires_at: string;
          invited_by: string | null;
          accepted_at: string | null;
          created_at: string;
        };
      };
    };
    Functions: {
      bootstrap_user_family: {
        Args: { p_force_create?: boolean };
        Returns: Json;
      };
      create_family: {
        Args: { p_family_name: string };
        Returns: Json;
      };
      enable_family_workspace: {
        Args: { p_family_id: string; p_family_name: string };
        Returns: Json;
      };
      switch_active_family: {
        Args: { p_family_id: string };
        Returns: void;
      };
      create_family_invitation: {
        Args: { p_family_id: string; p_email: string; p_role: string };
        Returns: Json;
      };
      accept_family_invitation_by_token: {
        Args: { p_raw_token: string };
        Returns: Json;
      };
      accept_family_invitation_by_id: {
        Args: { p_invitation_id: string };
        Returns: Json;
      };
      cancel_family_invitation: {
        Args: { p_invitation_id: string };
        Returns: void;
      };
      update_family_info: {
        Args: { p_family_id: string; p_name: string };
        Returns: void;
      };
      transfer_family_ownership: {
        Args: { p_family_id: string; p_new_owner_user_id: string };
        Returns: void;
      };
      update_family_member_role: {
        Args: { p_family_id: string; p_target_user_id: string; p_new_role: string };
        Returns: void;
      };
      remove_family_member: {
        Args: { p_family_id: string; p_target_user_id: string };
        Returns: void;
      };
      leave_family: {
        Args: { p_family_id: string };
        Returns: Json;
      };
      archive_family: {
        Args: { p_family_id: string };
        Returns: void;
      };
      unarchive_family: {
        Args: { p_family_id: string };
        Returns: void;
      };
      create_category: {
        Args: { p_family_id: string; p_name: string; p_type: string; p_icon: string; p_color: string };
        Returns: Json;
      };
      update_category: {
        Args: { p_category_id: string; p_name: string; p_icon: string; p_color: string };
        Returns: Json;
      };
      archive_category: {
        Args: { p_category_id: string };
        Returns: void;
      };
      create_account: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_type: string;
          p_initial_balance?: number;
          p_institution?: string | null;
          p_color?: string;
        };
        Returns: Json;
      };
      update_account: {
        Args: {
          p_account_id: string;
          p_name: string;
          p_type: string;
          p_institution?: string | null;
          p_color?: string;
          p_initial_balance?: number | null;
          p_current_balance?: number | null;
        };
        Returns: Json;
      };
      delete_account: {
        Args: {
          p_account_id: string;
          p_delete_linked_data?: boolean;
        };
        Returns: Json;
      };
      archive_account: {
        Args: { p_account_id: string };
        Returns: void;
      };
      unarchive_account: {
        Args: { p_account_id: string };
        Returns: void;
      };
      create_transaction: {
        Args: {
          p_family_id: string;
          p_account_id: string;
          p_category_id: string;
          p_type: string;
          p_amount: number;
          p_transaction_date: string;
          p_description: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      create_transfer: {
        Args: {
          p_family_id: string;
          p_from_account_id: string;
          p_to_account_id: string;
          p_amount: number;
          p_transaction_date: string;
          p_description?: string;
          p_notes?: string | null;
          p_admin_fee?: number;
        };
        Returns: Json;
      };
      update_transaction: {
        Args: {
          p_transaction_id: string;
          p_account_id: string;
          p_category_id: string | null;
          p_amount: number;
          p_transaction_date: string;
          p_description: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      delete_transaction: {
        Args: { p_transaction_id: string };
        Returns: void;
      };
      upsert_budget: {
        Args: {
          p_family_id: string;
          p_category_id: string;
          p_period_month: string;
          p_limit_amount: number;
          p_alert_threshold_pct?: number;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      update_budget: {
        Args: {
          p_budget_id: string;
          p_limit_amount: number;
          p_alert_threshold_pct?: number;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      delete_budget: {
        Args: { p_budget_id: string };
        Returns: void;
      };
      copy_budgets_from_month: {
        Args: {
          p_family_id: string;
          p_source_month: string;
          p_target_month: string;
        };
        Returns: Json;
      };
      create_savings_goal: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_goal_type: string;
          p_target_amount: number;
          p_target_date?: string | null;
          p_priority?: string;
          p_linked_account_id?: string | null;
          p_color?: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      update_savings_goal: {
        Args: {
          p_goal_id: string;
          p_name: string;
          p_goal_type: string;
          p_target_amount: number;
          p_target_date?: string | null;
          p_priority?: string;
          p_linked_account_id?: string | null;
          p_color?: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      adjust_goal_allocation: {
        Args: {
          p_goal_id: string;
          p_direction: string;
          p_amount: number;
          p_allocation_date: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      complete_savings_goal: {
        Args: { p_goal_id: string };
        Returns: Json;
      };
      realize_goal_purchase: {
        Args: {
          p_goal_id: string;
          p_account_id: string;
          p_category_id: string;
          p_amount: number;
          p_transaction_date: string;
          p_description?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      delete_savings_goal: {
        Args: { p_goal_id: string };
        Returns: void;
      };
      create_bill: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_category_id: string;
          p_amount: number;
          p_due_date: string;
          p_frequency?: string;
          p_auto_generate_next?: boolean;
          p_default_account_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      update_bill: {
        Args: {
          p_bill_id: string;
          p_name: string;
          p_category_id: string;
          p_amount: number;
          p_due_date: string;
          p_frequency?: string;
          p_auto_generate_next?: boolean;
          p_default_account_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      pay_bill: {
        Args: {
          p_bill_id: string;
          p_account_id: string;
          p_amount: number;
          p_payment_date: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      delete_bill: {
        Args: { p_bill_id: string };
        Returns: void;
      };
      create_debt: {
        Args: {
          p_family_id: string;
          p_type: string;
          p_counterparty_name: string;
          p_principal_amount: number;
          p_description: string;
          p_loan_date?: string;
          p_due_date?: string | null;
          p_record_cash_movement?: boolean;
          p_disbursement_account_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      update_debt: {
        Args: {
          p_debt_id: string;
          p_counterparty_name: string;
          p_description: string;
          p_principal_amount?: number | null;
          p_loan_date?: string | null;
          p_due_date?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      record_debt_settlement: {
        Args: {
          p_debt_id: string;
          p_account_id: string;
          p_principal_amount: number;
          p_interest_fee_amount?: number;
          p_settlement_date?: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      delete_debt: {
        Args: { p_debt_id: string };
        Returns: Json;
      };
      delete_debt_settlement: {
        Args: { p_settlement_id: string };
        Returns: Json;
      };
      get_family_users_for_owner: {
        Args: { p_family_id: string };
        Returns: Json;
      };
      owner_update_family_user: {
        Args: {
          p_family_id: string;
          p_target_user_id: string;
          p_full_name: string;
          p_new_role?: string | null;
        };
        Returns: Json;
      };
      owner_remove_family_user: {
        Args: {
          p_family_id: string;
          p_target_user_id: string;
        };
        Returns: Json;
      };
      export_family_backup: {
        Args: { p_family_id: string };
        Returns: Json;
      };
      restore_family_backup: {
        Args: {
          p_family_id: string;
          p_backup_data: Json;
        };
        Returns: Json;
      };
    };
  };
}
