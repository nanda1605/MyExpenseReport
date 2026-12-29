import { lazy, Suspense, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { useCategories } from '../../data/useReferenceData';
import { useRangeTransactions } from '../../data/useTransactions';
import { periodSummary } from '../../domain/calendar';
import { filterByMember } from '../../domain/memberFilter';
import { isDay, parseLocalDate, shownMonth } from '../../lib/dates';
import { formatEUR } from '../../lib/money';
import { MemberFilterBar } from '../../ui/MemberFilterBar';
import { memberLabel } from '../../ui/memberOptions';
import { useMemberFilter } from '../../ui/useMemberFilter';
import { SummaryBar } from '../calendar/SummaryBar';
import { CategoryDrillDown } from './CategoryDrillDown';
import { CategoryList } from './CategoryList';
import { CategoryMonthTable } from './CategoryMonthTable';
import { ChartBoundary } from './ChartBoundary';
import { incomeAndExpense, monthsBetween, trendOf } from './months';
import { type Filters, ReportFilters } from './ReportFilters';
import { ExportReport } from './ExportReport';
import { describeCategory, namedShares, slicesOf } from './shares';
import { typeFrom } from './types';
import { TypeTabs } from './TypeTabs';

// Recharts is large, so it is left out of the first load.
const DonutChart = lazy(() => import('./DonutChart'));
const MonthlyBars = lazy(() => import('./MonthlyBars'));
const TrendLine = lazy(() => import('./TrendLine'));

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// Year, dates, filters and opened category live in the address, so that "back" returns to them.
function useShown() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('year') ?? '';
  const year = /^\d{4}$/.test(asked) ? Number(asked) : Number(shownMonth(params.get('month')).slice(0, 4));
  const filters: Filters = {
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    only: params.get('only') ?? '',
  };
  const ranged = isDay(filters.from) && isDay(filters.to) && filters.from <= filters.to;
  const from = ranged ? filters.from : `${year}-01-01`;
  const to = ranged ? filters.to : `${year}-12-31`;

  const changed = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === '') next.delete(key);
      else next.set(key, value);
    }
    return next;
  };
  const show = (changes: Record<string, string>) => setParams(changed(changes), { replace: true });
  // A step in the history of its own, so that the phone's "back" closes the category.
  const open = (category: string) => setParams(changed({ category }), { state: { fromReport: true } });
  const navigate = useNavigate();
  const openedHere = useLocation().state?.fromReport === true;
  const close = () => (openedHere ? navigate(-1) : show({ category: '' }));

  const type = typeFrom(params.get('type'));
  return { year, filters, ranged, from, to, type, category: params.get('category'), show, open, close };
}

export function AnnualReport() {
  const { year, filters, ranged, from, to, type, category, show, open, close } = useShown();
  const { filter, setFilter } = useMemberFilter();
  const { user } = useAuth();
  const { ready } = useData();
  const { data: categories } = useCategories();
  const { data, complete, error } = useRangeTransactions(from, to);
  // The row to return to.
  const [opened, setOpened] = useState<string | null>(null);
  const chart = useRef<HTMLDivElement>(null);

  // Only a whole period is shown: the months that did load must not pass for all of it.
  const shown = complete
    ? filterByMember(data ?? [], filter, user?.email ?? '').filter(
        (t) => !t.deleted && (!filters.only || t.category === filters.only),
      )
    : undefined;
  const summary = shown ? periodSummary(shown, 0) : {};
  const shares = namedShares(shown ?? [], type.value, categories);
  const slices = slicesOf(shares);
  const months = monthsBetween(from, to);
  const bars = incomeAndExpense(shown ?? [], months);
  const years = [...new Set((shown ?? []).filter((t) => t.type === type.value).map((t) => Number(t.date.slice(0, 4))))].sort();
  const period = ranged ? `${date.format(parseLocalDate(from))} – ${date.format(parseLocalDate(to))}` : String(year);

  const change = (changes: Record<string, string>) => {
    setOpened(null);
    show(changes);
  };

  const status = (
    <>
      {error && (
        <p role="alert" className="text-expense">
          {error.message}
        </p>
      )}
      {!complete && !error && (
        <p role="status" className="text-muted">
          {ready ? 'Loading…' : 'Connect to load the whole period.'}
        </p>
      )}
    </>
  );

  if (category) {
    const { name, icon } = describeCategory(categories, category);
    const trend = trendOf(shown ?? [], months, type.value, category);
    return (
      <CategoryDrillDown
        key={category}
        title={name}
        icon={icon}
        period={[period, type.label, filter !== 'everyone' && memberLabel(filter)].filter(Boolean).join(' · ')}
        category={category}
        type={type.value}
        transactions={shown}
        status={status}
        onBack={close}
        withYear={from.slice(0, 4) !== to.slice(0, 4)}
      >
        <ChartBoundary>
          <Suspense fallback={<div className="h-[160px]" />}>
            <TrendLine points={trend} />
          </Suspense>
        </ChartBoundary>
        <table className="sr-only">
          <caption>Monthly trend</caption>
          <tbody>
            {trend.map((point) => (
              <tr key={point.label}>
                <th scope="row">{point.label}</th>
                <td>{formatEUR(point.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CategoryDrillDown>
    );
  }

  const step = (years: number, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => change({ year: String(year + years) })}
      className="min-h-11 min-w-11 rounded bg-surface text-2xl"
    >
      {sign}
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Report</h1>
      <div className="flex items-center gap-1">
        {!ranged && step(-1, 'Previous year', '‹')}
        <h2 className="min-h-11 flex-1 content-center text-center text-xl font-semibold">{period}</h2>
        {!ranged && step(1, 'Next year', '›')}
      </div>
      <MemberFilterBar value={filter} onChange={setFilter} />
      <ReportFilters filters={filters} categories={categories ?? []} onChange={(changes) => change({ ...changes })} />
      <SummaryBar summary={summary} totalLabel="Net" noBalances />
      {status}
      {shown && (
        <>
          <ChartBoundary>
            <Suspense fallback={<div className="h-[180px]" />}>
              <MonthlyBars points={bars} />
            </Suspense>
          </ChartBoundary>
          <p aria-hidden="true" className="flex justify-center gap-4 text-sm">
            <span className="text-income">■ Income</span>
            <span className="text-expense">■ Expense</span>
          </p>
          <table className="sr-only">
            <caption>Income and expense {period}</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Income</th>
                <th scope="col">Expense</th>
              </tr>
            </thead>
            <tbody>
              {bars.map((bar) => (
                <tr key={bar.label}>
                  <th scope="row">{bar.label}</th>
                  <td>{formatEUR(bar.income)}</td>
                  <td>{formatEUR(bar.expense)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <TypeTabs value={type.value} onChange={(value) => change({ type: value })} />
      {shown && years.length === 0 && <p className="text-muted">{type.none} in this period.</p>}
      {slices.length > 0 && (
        <div ref={chart}>
          <ChartBoundary>
            <Suspense fallback={<div className="h-[200px]" />}>
              <DonutChart slices={slices} />
            </Suspense>
          </ChartBoundary>
        </div>
      )}
      {shares.length > 0 && (
        <ExportReport
          name={`report-${ranged ? `${from}_${to}` : year}-${type.value}`}
          title={[
            period,
            type.label,
            filters.only && describeCategory(categories, filters.only).name,
            filter !== 'everyone' && memberLabel(filter),
          ]
            .filter(Boolean)
            .join(' · ')}
          shares={shares}
          categories={categories}
          chart={chart}
        />
      )}
      {shares.length > 0 && (
        <CategoryList
          shares={shares}
          focused={opened}
          onOpen={(id) => {
            setOpened(id);
            open(id);
          }}
        />
      )}
      {years.map((y) => (
        <CategoryMonthTable
          key={y}
          year={y}
          type={type.value}
          label={type.label}
          transactions={shown ?? []}
          categories={categories}
        />
      ))}
    </div>
  );
}
