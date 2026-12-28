import { useCachedTransactions, useRangeTransactions } from '../../data/useTransactions';
import type { Transaction } from '../../domain/transaction';
import { formatLocalDate, todayLocal, parseLocalDate } from '../../lib/dates';

export type Suggestion = Pick<Transaction, 'note' | 'category' | 'amountCents'>;

const MAX_SUGGESTIONS = 5;
// Loaded for suggestions: this month and the two before, as each month not yet cached is a request.
// Older months are matched too when something else has cached them.
const HISTORY_MONTHS = 3;

const fold = (text: string) => text.trim().toLocaleLowerCase('de-DE');
const newestFirst = (a: Transaction, b: Transaction) =>
  b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

// Past notes starting with `prefix`, each with what was last entered under it.
export function suggestFromNotes(history: Transaction[], prefix: string, type: Transaction['type']): Suggestion[] {
  const start = fold(prefix);
  if (!start) return [];
  const found = new Map<string, Suggestion>();
  for (const { note, category, amountCents, ...row } of [...history].sort(newestFirst)) {
    const key = fold(note);
    if (row.deleted || row.type !== type || !key.startsWith(start) || found.has(key)) continue;
    found.set(key, { note: note.trim(), category, amountCents });
    if (found.size === MAX_SUGGESTIONS) break;
  }
  return [...found.values()];
}

function historyRange() {
  const today = parseLocalDate(todayLocal());
  const day = (months: number, date: number) =>
    formatLocalDate(new Date(today.getFullYear(), today.getMonth() + months, date, 12));
  // Day 0 of a month is the last day of the one before.
  return { from: day(1 - HISTORY_MONTHS, 1), to: day(1, 0) };
}

export function useNoteSuggestions(prefix: string, type: Transaction['type']) {
  const { from, to } = historyRange();
  // Its rows are read from the cache with the rest. Calling it also renders again as they arrive.
  useRangeTransactions(from, to);
  const cached = useCachedTransactions();
  return prefix.trim() ? suggestFromNotes(cached(), prefix, type) : [];
}
