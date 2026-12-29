import { lazy, Suspense, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { useCategories } from '../../data/useReferenceData';
import { useMonthTransactions } from '../../data/useTransactions';
import { filterByMember } from '../../domain/memberFilter';
import { addMonths, parseLocalDate, shownMonth } from '../../lib/dates';
import { MemberFilterBar } from '../../ui/MemberFilterBar';
import { memberLabel } from '../../ui/memberOptions';
import { useMemberFilter } from '../../ui/useMemberFilter';
import { SummaryBar } from '../calendar/SummaryBar';
import { useMonthSummary } from '../calendar/useMonthSummary';
import { CategoryDrillDown } from './CategoryDrillDown';
import { CategoryList } from './CategoryList';
import { ChartBoundary } from './ChartBoundary';
import { ExportReport } from './ExportReport';
import { describeCategory, namedShares, slicesOf } from './shares';
import { typeFrom } from './types';
import { TypeTabs } from './TypeTabs';

// Recharts is large, so it is left out of the first load.
const DonutChart = lazy(() => import('./DonutChart'));

const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

// Month, tab and opened category live in the address, so that "back" returns to them.
function useShown() {
  const [params, setParams] = useSearchParams();
  const month = shownMonth(params.get('month'));
  const type = typeFrom(params.get('type'));
  const category = params.get('category');
  const navigate = useNavigate();
  const openedHere = useLocation().state?.fromReport === true;
  const { filter, setFilter } = useMemberFilter();
  // The rest of the address stays, including what the annual view has chosen.
  const changed = (next: { month?: string; type?: string; category?: string }) => {
    const changedParams = new URLSearchParams(params);
    changedParams.delete('category');
    for (const [key, value] of Object.entries({ month, type: type.value, ...next })) changedParams.set(key, value);
    return changedParams;
  };
  const show = (next: { month?: string; type?: string }) => setParams(changed(next), { replace: true });
  // A step in the history of its own, so that the phone's "back" closes the category.
  const open = (id: string) => setParams(changed({ category: id }), { state: { fromReport: true } });
  // Reached by its address, there is no report behind it to step back to.
  const close = () => (openedHere ? navigate(-1) : show({}));
  return { month, type, category, show, open, close, filter, setFilter };
}

export function MonthlyReport() {
  const { month, type, category, show, open, close, filter, setFilter } = useShown();
  const { user } = useAuth();
  // The row to return to.
  const [opened, setOpened] = useState<string | null>(null);
  const { ready } = useData();
  const { data, error } = useMonthTransactions(month);
  const { data: categories } = useCategories();
  const shown = data && filterByMember(data, filter, user?.email ?? '');
  const summary = useMonthSummary(month, shown);
  const chart = useRef<HTMLDivElement>(null);

  const shares = namedShares(shown ?? [], type.value, categories);
  const title = monthTitle.format(parseLocalDate(`${month}-01`));
  const slices = slicesOf(shares);

  const step = (months: number, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        setOpened(null);
        show({ month: addMonths(month, months) });
      }}
      className="min-h-11 min-w-11 rounded bg-surface text-2xl"
    >
      {sign}
    </button>
  );

  const status = (
    <>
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
    </>
  );

  if (category) {
    const { name, icon } = describeCategory(categories, category);
    return (
      <CategoryDrillDown
        key={category}
        title={name}
        icon={icon}
        period={[title, type.label, filter !== 'everyone' && memberLabel(filter)].filter(Boolean).join(' · ')}
        category={category}
        type={type.value}
        transactions={shown}
        status={status}
        onBack={close}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Report</h1>
      <div className="flex items-center gap-1">
        {step(-1, 'Previous month', '‹')}
        <h2 className="flex-1 text-center text-xl font-semibold">{title}</h2>
        {step(1, 'Next month', '›')}
      </div>
      <MemberFilterBar value={filter} onChange={setFilter} />
      <SummaryBar summary={summary} totalLabel="Net" noBalances={filter !== 'everyone'} />
      <TypeTabs
        value={type.value}
        onChange={(value) => {
          setOpened(null);
          show({ type: value });
        }}
      />
      {status}
      {data && shares.length === 0 && <p className="text-muted">{type.none} this month.</p>}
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
          name={`report-${month}-${type.value}`}
          title={[title, type.label, filter !== 'everyone' && memberLabel(filter)].filter(Boolean).join(' · ')}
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
    </div>
  );
}
