import { byCategory } from '../../domain/reports';
import type { Transaction } from '../../domain/transaction';
import type { Category } from '../../domain/types';
import type { NamedShare } from './CategoryList';

export function describeCategory(categories: Category[] | undefined, id: string) {
  const found = categories?.find((c) => c.id === id);
  return { name: found?.name ?? 'Unknown category', icon: found?.icon ?? '❓', color: found?.color ?? '#94a3b8' };
}

export const namedShares = (
  transactions: Transaction[],
  type: Transaction['type'],
  categories: Category[] | undefined,
): NamedShare[] => byCategory(transactions, type).map((share) => ({ ...share, ...describeCategory(categories, share.category) }));

// A total of zero or less, typed into the Sheet by hand, has no sector.
export const slicesOf = (shares: NamedShare[]) =>
  shares
    .filter((s) => s.totalCents > 0)
    .map((s) => ({ id: s.category, name: s.name, cents: s.totalCents, color: s.color }));
