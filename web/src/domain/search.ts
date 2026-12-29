// Finding entries (task 5.3). Pure. Every given criterion has to match.
import { normaliseEmail } from './memberFilter';
import type { Transaction } from './transaction';

export interface SearchCriteria {
  text?: string; // in the note, whatever the case
  dateFrom?: string; // YYYY-MM-DD, included
  dateTo?: string; // included
  minCents?: number; // included
  maxCents?: number; // included
  category?: string; // Category.id
  member?: string; // email of who entered it
}

export function searchTransactions(txs: Transaction[], criteria: SearchCriteria): Transaction[] {
  const { dateFrom, dateTo, minCents, maxCents, category } = criteria;
  const text = criteria.text?.trim().toLowerCase();
  const member = criteria.member && normaliseEmail(criteria.member);

  return txs.filter(
    (t) =>
      !t.deleted &&
      (!text || t.note.toLowerCase().includes(text)) &&
      (!dateFrom || t.date >= dateFrom) &&
      (!dateTo || t.date <= dateTo) &&
      (minCents === undefined || t.amountCents >= minCents) &&
      (maxCents === undefined || t.amountCents <= maxCents) &&
      (!category || t.category === category) &&
      (!member || normaliseEmail(t.createdBy) === member),
  );
}
