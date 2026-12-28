import { Link } from 'react-router-dom';
import { useCategories } from '../../data/useReferenceData';
import { dailyTotals } from '../../domain/calendar';
import type { Transaction } from '../../domain/transaction';
import { parseLocalDate } from '../../lib/dates';
import { MemberChip } from '../../ui/MemberChip';
import { signed } from './amounts';

const title = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

interface Props {
  date: string;
  transactions: Transaction[]; // of this date
  onEdit(transaction: Transaction, opener: HTMLElement): void;
}

export function DayDetail({ date, transactions, onEdit }: Props) {
  const { data: categories } = useCategories();
  const totals = dailyTotals(transactions).get(date);
  const oldestFirst = [...transactions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return (
    <section aria-labelledby="day-title" className="rounded-lg bg-surface p-3">
      <h2 id="day-title" className="font-semibold">
        {title.format(parseLocalDate(date))}
      </h2>
      {totals ? (
        <p className="text-sm text-muted">Day total: {signed(totals.income - totals.expense)} €</p>
      ) : (
        <p className="text-muted">No entries.</p>
      )}
      <ul>
        {oldestFirst.map((t) => {
          const category = categories?.find((c) => c.id === t.category);
          return (
            <li key={t.id}>
              <button type="button" onClick={(e) => onEdit(t, e.currentTarget)} className="flex min-h-12 w-full items-center gap-2 text-left">
                <span aria-hidden="true" className="text-2xl">
                  {category?.icon ?? '❓'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block">{category?.name ?? 'Unknown category'}</span>
                  <span className="block truncate text-sm text-muted">{t.note}</span>
                  <MemberChip email={t.createdBy} name={t.createdByName} />
                </span>
                <span className={`tabular-nums ${t.type === 'expense' ? 'text-expense' : 'text-income'}`}>
                  {signed(t.type === 'expense' ? -t.amountCents : t.amountCents)} €
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Link to={`/?date=${date}`} className="mt-2 flex min-h-11 items-center justify-center rounded bg-accent font-medium text-surface">
        <span aria-hidden="true" className="mr-2">
          +
        </span>
        Add on this day
      </Link>
    </section>
  );
}
