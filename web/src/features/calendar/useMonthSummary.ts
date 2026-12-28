import { useBalanceBefore } from '../../data/useTransactions';
import { periodSummary } from '../../domain/calendar';
import type { Transaction } from '../../domain/transaction';

// The SummaryBar figures for one month. Those not loaded yet are left out, never zero.
export function useMonthSummary(month: string, transactions: Transaction[] | undefined) {
  const { data: previous } = useBalanceBefore(`${month}-01`);
  if (!transactions) return {};
  const figures = periodSummary(transactions, previous ?? 0);
  if (previous !== undefined) return figures;
  return { ...figures, previousBalance: undefined, balance: undefined };
}
