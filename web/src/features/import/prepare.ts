// Statement rows as the import preview shows them (task 4.3). Pure.
import { txHash } from '../../domain/hash';
import { makeCategoriser } from '../../domain/rules';
import type { Transaction } from '../../domain/transaction';
import type { Category, Rule } from '../../domain/types';
import type { RawRow } from './types';

// The longest description the server accepts.
export const MAX_NOTE = 1000;

export interface PreviewRow {
  key: string; // tells identical rows apart in the preview
  date: string;
  note: string;
  amountCents: number; // positive; the sign is in type
  type: 'expense' | 'income';
  category: string | null; // Category.id; null is "Uncategorised"
  hash: string;
  duplicate: boolean; // already in the Sheet
  possibleRepeat: boolean; // the same as an earlier row of this file
  excluded: boolean;
  check?: string; // why the user has to choose; excluded until then
  undecided?: boolean;
  ignored?: string; // why the bank profile leaves it out
}

// `existing` must cover the file's whole date range, so that the duplicates counted here are the
// ones the server will skip.
export function prepareImport(
  raw: RawRow[],
  existing: Transaction[],
  rules: Rule[],
  opts: { negativeIsExpense: boolean; categories: Category[] },
): PreviewRow[] {
  const inSheet = new Set(existing.filter((t) => !t.deleted).map((t) => t.hash));
  const inFile = new Set<string>();

  const typeOf = new Map(opts.categories.map((c) => [c.id, c.type]));
  const categoriser = (type: PreviewRow['type']) => makeCategoriser(rules.filter((r) => typeOf.get(r.category) === type));
  const categorise = { expense: categoriser('expense'), income: categoriser('income') };

  return raw.map(({ date, note, signedCents, check, ignored }, index) => {
    const type = signedCents < 0 === opts.negativeIsExpense ? 'expense' : 'income';
    const amountCents = Math.abs(signedCents);
    const hash = txHash(date, amountCents, note);
    const duplicate = inSheet.has(hash);
    const possibleRepeat = inFile.has(hash);
    inFile.add(hash);
    return {
      key: String(index),
      date,
      note,
      amountCents,
      type,
      category: categorise[type](note),
      hash,
      duplicate,
      possibleRepeat,
      excluded: duplicate || check !== undefined || ignored !== undefined,
      ...(check === undefined ? {} : { check }),
      ...(ignored === undefined ? {} : { ignored }),
    };
  });
}
