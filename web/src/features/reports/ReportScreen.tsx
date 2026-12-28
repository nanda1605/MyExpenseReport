import { useSearchParams } from 'react-router-dom';
import { AnnualReport } from './AnnualReport';
import { MonthlyReport } from './MonthlyReport';

const VIEWS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual' },
] as const;

export function ReportScreen() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'annual' ? 'annual' : 'monthly';

  // The month, tab and member stay, so that switching back returns to them.
  const show = (next: string) => {
    const changed = new URLSearchParams(params);
    if (next === 'annual') changed.set('view', next);
    else changed.delete('view');
    setParams(changed, { replace: true });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* An opened category has its own way back. */}
      {!params.get('category') && (
        <div role="group" aria-label="View" className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1">
          {VIEWS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => show(value)}
              className="min-h-11 rounded aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {view === 'annual' ? <AnnualReport /> : <MonthlyReport />}
    </div>
  );
}
