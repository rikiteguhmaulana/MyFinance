import { ledgerService, type Account, type TransactionWithRelations } from '@/services/ledger.service';
import { debtsService, type DebtWithEvaluation } from '@/services/debts.service';
import type { ReportPeriodWindow } from '@/lib/reports/math';

export interface ReportsDataset {
  currentTransactions: TransactionWithRelations[];
  previousTransactions: TransactionWithRelations[];
  accounts: Account[];
  debts: DebtWithEvaluation[];
}

export const reportsService = {
  /**
   * Loads all RLS-scoped financial datasets required to render analytics
   * for the chosen period and its comparison period.
   */
  async getReportsDataset(
    familyId: string,
    window: ReportPeriodWindow,
    accountId?: string
  ): Promise<ReportsDataset> {
    const [currentTransactions, previousTransactions, accounts, debts] = await Promise.all([
      ledgerService.getTransactions(
        familyId,
        {
          startDate: window.current.startDate,
          endDate: window.current.endDate,
          accountId: accountId || undefined,
        },
        2000
      ),
      ledgerService.getTransactions(
        familyId,
        {
          startDate: window.previous.startDate,
          endDate: window.previous.endDate,
          accountId: accountId || undefined,
        },
        2000
      ),
      ledgerService.getAccounts(familyId, false),
      debtsService.getDebts(familyId).catch(() => [] as DebtWithEvaluation[]),
    ]);

    return {
      currentTransactions,
      previousTransactions,
      accounts,
      debts,
    };
  },
};
