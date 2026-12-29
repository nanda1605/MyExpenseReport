import { useCallback, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { useDeleteTransaction, useMonthTransactions, useUpdateTransaction } from '../../data/useTransactions';
import { dailyTotals, monthGrid } from '../../domain/calendar';
import { filterByMember } from '../../domain/memberFilter';
import type { Transaction } from '../../domain/transaction';
import { addMonths, isDay, parseLocalDate, shownMonth, todayLocal } from '../../lib/dates';
import { formatEUR } from '../../lib/money';
import { MemberFilterBar } from '../../ui/MemberFilterBar';
import { useMemberFilter } from '../../ui/useMemberFilter';
import { bare, signed } from './amounts';
import { DayDetail } from './DayDetail';
import { EditTransactionSheet } from './EditTransactionSheet';
import { SummaryBar } from './SummaryBar';
import { useMonthSummary } from './useMonthSummary';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const dayName = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// The month and the chosen day live in the address, so that "back" returns to them.
function useShown() {
  const [params, setParams] = useSearchParams();
  const month = shownMonth(params.get('month'));
  const day = params.get('day') ?? '';
  const selected = isDay(day) && day.startsWith(month) ? day : null;
  const { filter, setFilter, keepMember } = useMemberFilter();
  const show = (next: { month: string; day?: string }) => setParams(keepMember(next), { replace: true });
  return { month, selected, show, filter, setFilter };
}

export function CalendarScreen() {
  const { month, selected, show, filter, setFilter } = useShown();
  const { user } = useAuth();
  const { ready } = useData();
  const { data, error } = useMonthTransactions(month);
  const shown = data && filterByMember(data, filter, user?.email ?? '');
  const summary = useMonthSummary(month, shown);
  const update = useUpdateTransaction();
  const remove = useDeleteTransaction();
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const grid = useRef<HTMLTableElement>(null);
  const close = useCallback(() => setEditing(null), []);

  const totals = dailyTotals(shown ?? []);
  const today = todayLocal();

  const edit = (transaction: Transaction, button: HTMLElement) => {
    opener.current = button;
    setEditing(transaction);
  };

  // An entry that leaves the day takes its button along, so focus goes to the day instead.
  const leaveDay = () => {
    opener.current = grid.current?.querySelector('button[aria-pressed="true"]') ?? null;
  };

  // Closed at once, without waiting for the server. A refused change is named.
  const send = (what: string, transaction: Transaction, write: Promise<unknown>) => {
    setEditing(null);
    setRefused(null);
    write.catch((failure: Error) =>
      setRefused(`${what}: ${formatEUR(transaction.amountCents)} ${transaction.note} (${failure.message})`),
    );
  };

  const step = (months: number, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => show({ month: addMonths(month, months) })}
      className="min-h-11 min-w-11 rounded bg-surface text-2xl"
    >
      {sign}
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Calendar</h1>
      <div className="flex justify-end">
        <Link to="search" className="flex min-h-11 items-center px-3 font-medium text-accent">
          Search
        </Link>
      </div>
      {/* Wider than the page: four buttons leave a long month name little room on a small phone. */}
      <div className="-mx-3 flex items-center gap-1">
        {step(-12, 'Previous year', '«')}
        {step(-1, 'Previous month', '‹')}
        <h2 className="flex-1 text-center text-xl font-semibold">{monthTitle.format(parseLocalDate(`${month}-01`))}</h2>
        {step(1, 'Next month', '›')}
        {step(12, 'Next year', '»')}
      </div>
      <MemberFilterBar value={filter} onChange={setFilter} />
      <SummaryBar summary={summary} noBalances={filter !== 'everyone'} />
      {error && (
        <p role="alert" className="text-expense">
          {error.message}
        </p>
      )}
      {!data && !error && (
        <p role="status" className="text-muted">
          {ready ? 'Loading…' : 'Connect to load this month.'}
        </p>
      )}
      {refused && (
        <p role="alert" className="text-expense">
          {refused}
        </p>
      )}
      {/* To the edges of the screen: inside the page's padding a day is under 44 px wide on a small phone. */}
      <table ref={grid} className="-mx-4 w-[calc(100%+2rem)] table-fixed border-collapse">
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th key={name} scope="col" className="text-xs font-normal text-muted">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(month, 1).map((week) => (
            <tr key={week[0].date}>
              {week.map(({ date, inMonth }) => {
                const number = Number(date.slice(8));
                if (!inMonth) {
                  return (
                    <td key={date} className="border border-muted/30 p-0.5 text-center align-top text-sm text-muted">
                      {number}
                    </td>
                  );
                }
                const { expense = 0, income = 0 } = totals.get(date) ?? {};
                const label = [
                  dayName.format(parseLocalDate(date)).replace(',', ''),
                  expense > 0 && `expense ${bare(expense)} €`,
                  income > 0 && `income ${bare(income)} €`,
                ];
                return (
                  <td key={date} className="border border-muted/30 p-0 align-top">
                    <button
                      type="button"
                      aria-label={label.filter(Boolean).join(', ')}
                      aria-current={date === today ? 'date' : undefined}
                      aria-pressed={date === selected}
                      onClick={() => show({ month, day: date })}
                      className="flex min-h-14 w-full flex-col items-center text-[0.625rem] leading-tight aria-pressed:bg-accent/15"
                    >
                      <span
                        className={`text-sm ${date === today ? 'rounded-full px-1.5 font-bold ring-2 ring-accent' : ''}`}
                      >
                        {number}
                      </span>
                      {expense > 0 && <span className="max-w-full tabular-nums text-expense [overflow-wrap:anywhere]">{signed(-expense)}</span>}
                      {income > 0 && <span className="max-w-full tabular-nums text-income [overflow-wrap:anywhere]">{signed(income)}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {selected && (
        <DayDetail date={selected} transactions={(shown ?? []).filter((t) => t.date === selected)} onEdit={edit} />
      )}
      {editing && (
        <EditTransactionSheet
          transaction={editing}
          returnTo={opener}
          onClose={close}
          onSave={(patch) => {
            if (patch.date) leaveDay();
            send('Not saved', editing, update.mutateAsync({ id: editing.id, patch }));
          }}
          onDelete={() => {
            leaveDay();
            send('Not deleted', editing, remove.mutateAsync({ id: editing.id }));
          }}
        />
      )}
    </div>
  );
}
