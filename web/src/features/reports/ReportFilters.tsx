import type { Category } from '../../domain/types';

const field = 'min-h-11 w-full rounded border border-muted bg-surface px-3';

export interface Filters {
  from: string; // YYYY-MM-DD, or '' when not chosen
  to: string;
  only: string; // Category.id, or '' for all
}

interface Props {
  filters: Filters;
  categories: Category[];
  onChange(changed: Partial<Filters>): void;
}

export function ReportFilters({ filters, categories, onChange }: Props) {
  const { from, to, only } = filters;
  const problem =
    from && to ? from > to && 'The first date is after the last.' : (from || to) && 'Choose both dates for a range.';

  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="flex min-w-0 flex-col">
        <span className="text-sm text-muted">From</span>
        <input type="date" value={from} onChange={(event) => onChange({ from: event.target.value })} className={field} />
      </label>
      <label className="flex min-w-0 flex-col">
        <span className="text-sm text-muted">To</span>
        <input type="date" value={to} onChange={(event) => onChange({ to: event.target.value })} className={field} />
      </label>
      {problem && <p className="col-span-2 text-sm text-muted">{problem}</p>}
      {(from || to) && (
        <button type="button" onClick={() => onChange({ from: '', to: '' })} className="col-span-2 min-h-11 text-accent">
          Clear dates
        </button>
      )}
      <label className="col-span-2 flex flex-col">
        <span className="text-sm text-muted">Category</span>
        <select value={only} onChange={(event) => onChange({ only: event.target.value })} className={field}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
