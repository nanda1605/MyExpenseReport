import { useState } from 'react';
import { byName } from '../../domain/byName';
import type { Category } from '../../domain/types';
import { isDay } from '../../lib/dates';
import { formatAmount, parseLocaleAmount } from '../../lib/money';
import { MAX_NOTE, type PreviewRow } from './prepare';

const field = 'min-h-11 min-w-0 rounded border border-muted bg-surface px-3';

export function CategoryOptions({ categories, type, current }: { categories: Category[]; type: Category['type']; current?: string | null }) {
  return (
    <>
      {categories
        // An archived category is offered only to a row that already has it.
        .filter((c) => c.type === type && (!c.archived || c.id === current))
        .sort(byName)
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
    </>
  );
}

// A text field that is applied on leaving it, so a half-typed value is never used. `parse` gives
// null for a value to refuse.
function Committed<T>(props: {
  label: string;
  type?: 'date';
  value: string;
  maxLength?: number;
  refusal?: string;
  parse(text: string): T | null;
  onCommit(value: T): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft === props.value) return setRefused(false);
    const value = props.parse(draft);
    setRefused(value === null);
    if (value !== null) props.onCommit(value);
  };

  return (
    <label className="flex min-w-0 flex-col">
      <span className="text-sm text-muted">{props.label}</span>
      <input
        type={props.type ?? 'text'}
        value={draft ?? props.value}
        maxLength={props.maxLength}
        aria-invalid={refused}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
        className={field}
      />
      {refused && <span className="text-sm text-expense">{props.refusal}</span>}
    </label>
  );
}

export interface Edit {
  date?: string;
  note?: string;
  amountCents?: number;
}

interface Props {
  rows: PreviewRow[];
  categories: Category[];
  selected: ReadonlySet<string>;
  onSelect(key: string, selected: boolean): void;
  onInclude(index: number, included: boolean): void;
  onCategory(index: number, category: string): void;
  onEdit(index: number, edit: Edit): void;
}

export function PreviewTable({ rows, categories, ...props }: Props) {
  return (
    <ul aria-label="Rows to import" className="rounded-lg bg-surface">
      {rows.map((row) => {
        const index = Number(row.key); // its place in the file, as only some rows may be shown
        // Cannot be sent as it is. Whether it was chosen is kept for when it can.
        const blocked = row.note.length > MAX_NOTE;
        return (
          <li key={row.key} className="flex flex-col gap-2 border-b border-bg p-3 last:border-0">
            <div className="flex flex-wrap items-center gap-x-4">
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={selected(row.key)}
                  onChange={(event) => props.onSelect(row.key, event.target.checked)}
                />
                Select
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={!row.excluded && !blocked}
                  disabled={blocked}
                  onChange={(event) => props.onInclude(index, event.target.checked)}
                />
                Import this row
              </label>
              <span className={`ml-auto font-medium ${row.type === 'expense' ? 'text-expense' : 'text-income'}`}>
                {row.type === 'expense' ? 'Expense' : 'Income'}
              </span>
            </div>
            {row.duplicate && <p className="text-sm font-medium text-expense">Already entered (duplicate)</p>}
            {row.ignored && <p className="text-sm text-muted">Left out: {row.ignored}</p>}
            {row.check && <p className="text-sm font-medium text-expense">Check: {row.check}</p>}
            {row.undecided && (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => props.onInclude(index, true)}
                  className="min-h-11 rounded px-2 text-accent disabled:opacity-50"
                >
                  Import it
                </button>
                <button type="button" onClick={() => props.onInclude(index, false)} className="min-h-11 rounded px-2 text-accent">
                  Leave it out
                </button>
              </div>
            )}
            {row.possibleRepeat && <p className="text-sm text-muted">Same as an earlier row of this file</p>}
            <div className="grid grid-cols-2 gap-2">
              <Committed
                label="Date"
                type="date"
                value={row.date}
                refusal="Enter a date."
                parse={(text) => (isDay(text) && text >= '2000' ? text : null)}
                onCommit={(date) => props.onEdit(index, { date })}
              />
              <Committed
                label="Amount (€)"
                value={formatAmount(row.amountCents)}
                refusal="Enter an amount above 0, like 1.234,56."
                parse={(text) => {
                  const cents = parseLocaleAmount(text);
                  return cents !== null && cents > 0 ? cents : null;
                }}
                onCommit={(amountCents) => props.onEdit(index, { amountCents })}
              />
            </div>
            <Committed
              label="Description"
              value={row.note}
              maxLength={MAX_NOTE}
              parse={(text) => text}
              onCommit={(note) => props.onEdit(index, { note })}
            />
            {blocked && (
              <p className="text-sm text-expense">The description is over 1.000 characters. Shorten it to import this row.</p>
            )}
            <label className="flex flex-col">
              <span className="text-sm text-muted">Category</span>
              <select className={field} value={row.category ?? ''} onChange={(event) => props.onCategory(index, event.target.value)}>
                <option value="" disabled>
                  Uncategorised
                </option>
                <CategoryOptions categories={categories} type={row.type} current={row.category} />
              </select>
            </label>
          </li>
        );
      })}
    </ul>
  );

  function selected(key: string) {
    return props.selected.has(key);
  }
}
