import { type ReactNode, useState } from 'react';
import { memberSplit } from '../../domain/reports';
import type { Transaction } from '../../domain/transaction';
import { parseLocalDate } from '../../lib/dates';
import { formatEUR } from '../../lib/money';

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayAndYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });

interface Props {
  title: string;
  icon: string;
  period: string; // "March 2026 · Expense"
  category: string; // Category.id
  type: Transaction['type'];
  transactions: Transaction[] | undefined; // of the whole period; undefined while not loaded
  status: ReactNode; // shown while there is nothing to list
  onBack(): void;
  withYear?: boolean; // for a period of more than one year
  children?: ReactNode; // shown above the entries
}

export function CategoryDrillDown({ title, icon, period, category, type, transactions, status, onBack, withYear, children }: Props) {
  const [split, setSplit] = useState(false);
  const listed = (transactions ?? [])
    .filter((t) => !t.deleted && t.type === type && t.category === category)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const total = listed.reduce((sum, t) => sum + t.amountCents, 0);
  // A transaction carries its author's name, so no list of users is needed.
  const names = new Map(listed.map((t) => [t.createdBy, t.createdByName || t.createdBy]));
  const members = [...memberSplit(listed, type)].sort(([, a], [, b]) => b - a);

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Report</h1>
      <button type="button" autoFocus onClick={onBack} className="min-h-11 self-start px-3 font-medium text-accent">
        <span aria-hidden="true">‹ </span>Back to report
      </button>
      <div>
        <h2 className="text-xl font-semibold">
          <span aria-hidden="true" className="mr-2">
            {icon}
          </span>
          {title}
        </h2>
        <p className="text-muted">{period}</p>
      </div>
      {status}
      {transactions && listed.length === 0 && <p className="text-muted">No entries.</p>}
      {listed.length > 0 && (
        <>
          <p className="font-semibold">Total: {formatEUR(total)}</p>
          {children}
          <button
            type="button"
            aria-expanded={split}
            onClick={() => setSplit(!split)}
            className="min-h-11 rounded bg-surface font-medium aria-expanded:bg-accent aria-expanded:text-surface"
          >
            Split by member
          </button>
          {split && (
            <ul aria-label="By member" className="rounded-lg bg-surface px-3">
              {members.map(([email, cents]) => (
                <li key={email} className="flex min-h-11 items-center justify-between gap-2">
                  <span className="truncate">{names.get(email)}</span>
                  <span className="tabular-nums">{formatEUR(cents)}</span>
                </li>
              ))}
            </ul>
          )}
          <ul aria-label="Entries" className="rounded-lg bg-surface px-3">
            {listed.map((t) => (
              <li key={t.id} className="flex min-h-12 items-center gap-3 py-1">
                <span className="w-14 shrink-0 text-sm text-muted">{(withYear ? dayAndYear : day).format(parseLocalDate(t.date))}</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words">{t.note || '—'}</span>
                  <span className="block truncate text-sm text-muted">{names.get(t.createdBy)}</span>
                </span>
                <span className="tabular-nums">{formatEUR(t.amountCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
