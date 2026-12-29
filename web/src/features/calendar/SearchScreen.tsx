// Search over all entries (task 5.3). The search lives in the address, so "back" returns to it.
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { useCategories } from '../../data/useReferenceData';
import { useCachedTransactions, useRangeTransactions } from '../../data/useTransactions';
import { byName } from '../../domain/byName';
import { filterByMember } from '../../domain/memberFilter';
import { searchTransactions } from '../../domain/search';
import { addMonths, isDay, parseLocalDate, todayLocal } from '../../lib/dates';
import { parseLocaleAmount } from '../../lib/money';
import { MemberChip } from '../../ui/MemberChip';
import { useOnline } from '../../lib/useOnline';
import { MemberFilterBar } from '../../ui/MemberFilterBar';
import { useMemberFilter } from '../../ui/useMemberFilter';
import { signed } from './amounts';

const PERIODS = [
  { value: 'year', label: 'Last 12 months' },
  { value: 'all', label: 'All time' },
  { value: 'own', label: 'Own dates' },
] as const;

// More would make a phone slow to type on.
const MOST = 200;

const FIELD = 'min-h-11 w-full min-w-0 rounded border border-muted bg-surface px-3';
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// The days to load and search. An own date that is not given leaves that end open.
function rangeOf(period: string, from: string, to: string): [string, string] {
  if (period === 'all') return ['0000-01-01', '9999-12-31'];
  if (period === 'own') return [isDay(from) ? from : '0000-01-01', isDay(to) ? to : '9999-12-31'];
  const month = todayLocal().slice(0, 7);
  const [year, number] = month.split('-').map(Number);
  return [`${addMonths(month, -11)}-01`, `${month}-${new Date(Date.UTC(year, number, 0)).getUTCDate()}`];
}

export function SearchScreen() {
  const { user } = useAuth();
  const { ready } = useData();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const { filter, setFilter } = useMemberFilter();
  const categories = useCategories();

  const value = (name: string) => params.get(name) ?? '';
  const set = (name: string, next: string) =>
    setParams(
      (previous) => {
        const changed = new URLSearchParams(previous);
        if (next) changed.set(name, next);
        else changed.delete(name);
        return changed;
      },
      { replace: true },
    );

  const text = value('q');
  const asked = value('period');
  const period = asked === 'all' || asked === 'own' ? asked : 'year';
  const min = value('min').trim();
  const max = value('max').trim();
  const category = value('category');

  const minCents = min ? parseLocaleAmount(min) : undefined;
  const maxCents = max ? parseLocaleAmount(max) : undefined;
  const unreadable = minCents === null || maxCents === null;
  // A period alone is not a search: that would list everything.
  const ownDates = period === 'own' && (isDay(value('from')) || isDay(value('to')));
  const searching = Boolean(text.trim() || min || max || category || filter !== 'everyone' || ownDates);
  const active = searching && !unreadable;

  const [from, to] = rangeOf(period, value('from'), value('to'));
  const transactions = useRangeTransactions(from, to, active);
  const cached = useCachedTransactions();
  // Until the whole range is there, whatever any screen has loaded is searched: offline, the months
  // seen in the calendar are not the ones asked for here.
  const entries = active ? (transactions.complete ? transactions.data : cached()) : undefined;

  const matches =
    entries && (transactions.complete || entries.length > 0)
      ? searchTransactions(filterByMember(entries, filter, user?.email ?? ''), {
          text,
          dateFrom: from,
          dateTo: to,
          minCents: minCents ?? undefined,
          maxCents: maxCents ?? undefined,
          category,
        }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      : undefined;

  const byId = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const total = matches?.reduce((sum, t) => sum + (t.type === 'expense' ? -t.amountCents : t.amountCents), 0) ?? 0;

  const input = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="flex min-w-0 flex-col gap-1">
      <span>{label}</span>
      <input {...props} value={value(name)} onChange={(event) => set(name, event.target.value)} className={FIELD} />
    </label>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Search</h1>
        <Link to="/calendar" className="flex min-h-11 items-center px-3 font-medium text-accent">
          Calendar
        </Link>
      </div>

      {input('q', 'Note contains', { type: 'text' })}
      <label className="flex flex-col gap-1">
        <span>Period</span>
        <select value={period} onChange={(event) => set('period', event.target.value === 'year' ? '' : event.target.value)} className={FIELD}>
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {period === 'own' && (
        <div className="grid grid-cols-2 gap-2">
          {input('from', 'From', { type: 'date' })}
          {input('to', 'To', { type: 'date' })}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {input('min', 'Amount from (€)', { type: 'text', inputMode: 'decimal' })}
        {input('max', 'Amount to (€)', { type: 'text', inputMode: 'decimal' })}
      </div>
      <label className="flex flex-col gap-1">
        <span>Category</span>
        <select value={category} onChange={(event) => set('category', event.target.value)} className={FIELD}>
          <option value="">Any category</option>
          {[...(categories.data ?? [])].sort(byName).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <MemberFilterBar value={filter} onChange={setFilter} />

      {unreadable && (
        <p role="alert" className="text-expense">
          Amounts must be numbers, like 12,50.
        </p>
      )}
      {transactions.error && (
        <p role="alert" className="text-expense">
          {transactions.error.message}
        </p>
      )}
      {!searching && <p className="text-muted">Type or choose something to search for.</p>}
      {active && !transactions.complete && !transactions.error && (
        <p className="text-muted">{ready && online ? 'Loading…' : 'Connect to search everything. Only what is on this device is searched.'}</p>
      )}
      {active && !transactions.complete && transactions.error && matches && (
        <p className="text-muted">Some entries could not be loaded, so this may not be all.</p>
      )}
      {matches?.length === 0 && transactions.complete && <p className="text-muted">Nothing found.</p>}
      {matches && matches.length > 0 && (
        <>
          <p role="status" data-testid="count" className="text-sm text-muted">
            {matches.length} {matches.length === 1 ? 'entry' : 'entries'}
            {/* A total of a part would pass for the whole. */}
            {transactions.complete && `, together ${signed(total)} €`}
          </p>
          {matches.length > MOST && <p className="text-sm text-muted">Showing the newest {MOST}.</p>}
          <ul aria-label="Results" className="rounded-lg bg-surface">
            {matches.slice(0, MOST).map((t) => (
              <li key={t.id} className="border-b border-bg last:border-0">
                <Link to={`/calendar?month=${t.date.slice(0, 7)}&day=${t.date}`} className="flex min-h-12 items-center gap-2 p-2">
                  <span aria-hidden="true" className="text-2xl">
                    {byId.get(t.category)?.icon ?? '❓'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block">{byId.get(t.category)?.name ?? 'Unknown category'}</span>
                    <span className="block truncate text-sm text-muted">{t.note}</span>
                    <span className="flex items-center gap-2 text-sm text-muted">
                      {shortDay.format(parseLocalDate(t.date))}
                      <MemberChip email={t.createdBy} name={t.createdByName} />
                    </span>
                  </span>
                  <span className={`tabular-nums ${t.type === 'expense' ? 'text-expense' : 'text-income'}`}>
                    {signed(t.type === 'expense' ? -t.amountCents : t.amountCents)} €
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
