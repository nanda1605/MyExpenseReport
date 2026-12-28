import { type Dispatch, type SetStateAction, useState } from 'react';
import { useData } from '../../data/useData';
import { ConfirmButton } from './ConfirmStep';
import { chosenRows, composeImport, type Group, groupOf, type ImportRow } from './confirm';
import { useRangeTransactions } from '../../data/useTransactions';
import { useOnline } from '../../lib/useOnline';
import type { Category, Rule } from '../../domain/types';
import { prepareImport } from './prepare';
import { CategoryOptions, type Edit, PreviewTable } from './PreviewTable';
import type { RawRow } from './types';

// A row of the file with what the user changed about it.
export interface Item {
  raw: RawRow;
  category?: string;
  excluded?: boolean; // unset: excluded if it is a duplicate
  restored?: boolean; // taken back from what the bank profile leaves out
}

const TABS: { group: Group; label: string }[] = [
  { group: 'done', label: 'Categorised' },
  { group: 'todo', label: 'Yet to categorise' },
  { group: 'ignored', label: 'Ignored' },
];

interface Props {
  items: Item[];
  onItems: Dispatch<SetStateAction<Item[]>>;
  negativeIsExpense: boolean;
  categories: Category[];
  rules: Rule[];
  onConfirm(rows: ImportRow[], leftOut: number): void;
}

export function PreviewStep({ items, onItems, negativeIsExpense, categories, rules, onConfirm }: Props) {
  const { ready } = useData();
  const online = useOnline();
  const dates = items.map((item) => item.raw.date).sort();
  const existing = useRangeTransactions(dates[0], dates[dates.length - 1]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulk, setBulk] = useState('');

  const typeOf = new Map(categories.map((c) => [c.id, c.type]));
  // Derived afresh from the rows, so that an edit re-checks duplicates and repeats.
  const rows = prepareImport(
    items.map((item) => item.raw),
    existing.data ?? [],
    rules,
    { negativeIsExpense, categories },
  ).map((row, i) => {
    const { category, excluded, restored } = items[i];
    return {
      ...row,
      // A choice made before the sign was switched may be of the other type.
      category: category && typeOf.get(category) === row.type ? category : row.category,
      // A row taken back is like any other: excluded only if it is a duplicate.
      excluded: excluded ?? (restored ? row.duplicate : row.excluded),
      undecided: row.check !== undefined && !row.duplicate && excluded === undefined,
    };
  });
  // Starts where there is work. Fixed once the duplicates are known, so that finishing a tab's last row
  // does not move the view away.
  const [pinned, setTab] = useState<Group | null>(null);
  const tab = pinned ?? (rows.some((row) => groupOf(row) === 'todo') ? 'todo' : 'done');
  if (pinned === null && existing.complete) setTab(tab);
  // Where an edited row stays for now. Leaving a field applies the edit, and a row that moved at that
  // moment would take with it whatever was being clicked.
  const [held, setHeld] = useState<Record<string, Group>>({});
  const place = (row: (typeof rows)[number]) => held[row.key] ?? groupOf(row);
  const release = (keys: Iterable<string>) =>
    setHeld((all) => {
      const next = { ...all };
      for (const key of keys) delete next[key];
      return next;
    });
  const shown = rows.filter((row) => place(row) === tab);
  // Only rows in view are selected or assigned to.
  const chosen = new Set(shown.filter((row) => selected.has(row.key)).map((row) => row.key));

  const change = (index: number, patch: Partial<Item>) =>
    onItems((all) => all.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  // Ticking a row that is already entered asks for it twice. Ticking a left-out row that is not only
  // takes it back, so that a later match leaves it out again.
  const include = (index: number, on: boolean) => {
    const row = rows[index];
    const restored = items[index].restored || (on && row.ignored !== undefined);
    release([row.key]);
    change(index, { restored, excluded: !on ? true : row.ignored !== undefined && !row.duplicate ? undefined : false });
  };

  const edit = (index: number, { date, note, amountCents }: Edit) => {
    const { key } = rows[index];
    setHeld((all) => ({ ...all, [key]: place(rows[index]) }));
    onItems((all) =>
      all.map((item, i) => {
        if (i !== index) return item;
        const raw = { ...item.raw };
        if (date !== undefined) raw.date = date;
        if (note !== undefined) raw.note = note;
        if (amountCents !== undefined) raw.signedCents = Math.sign(raw.signedCents) * amountCents;
        // Changed rows are checked afresh: an earlier "import anyway" was for the old values.
        return { ...item, raw, excluded: item.excluded || undefined };
      }),
    );
  };

  const assign = () => {
    onItems((all) =>
      all.map((item, i) => (chosen.has(rows[i].key) && rows[i].type === typeOf.get(bulk) ? { ...item, category: bulk } : item)),
    );
    release(chosen);
    setSelected(new Set());
    setBulk('');
  };

  const included = chosenRows(rows);
  const tooLong = rows.filter((row) => !row.excluded).length - included.length;
  const duplicates = rows.filter((row) => row.duplicate).length;
  const uncategorised = included.filter((row) => row.category === null).length;
  const undecided = rows.filter((row) => row.undecided).length;
  // Why the rows cannot be sent yet. Without every entry of the dates, duplicates are unknown.
  const blocked = !ready || !online
    ? 'Import needs a connection.'
    : !existing.complete
      ? 'Duplicates have not been checked yet.'
      : undecided > 0
        ? 'Choose whether to import each row marked to check.'
      : uncategorised > 0
        ? 'Assign a category to every row you are importing.'
        : null;

  return (
    <div className="flex flex-col gap-3">
      <p data-testid="import-count" className="font-medium" role="status">
        {included.length} of {rows.length} rows will be imported.
      </p>
      {duplicates > 0 && <p className="text-muted">{duplicates === 1 ? '1 row is' : `${duplicates} rows are`} already entered.</p>}
      {uncategorised > 0 && (
        <p className="text-expense">{uncategorised === 1 ? '1 row needs' : `${uncategorised} rows need`} a category.</p>
      )}
      {undecided > 0 && (
        <p className="text-expense">{undecided === 1 ? '1 row needs' : `${undecided} rows need`} your choice.</p>
      )}
      {tooLong > 0 && (
        <p className="text-expense">
          {tooLong === 1 ? '1 row has' : `${tooLong} rows have`} a description that is too long.
        </p>
      )}
      {!existing.complete && (
        <p role="alert" className="text-expense">
          {existing.error?.message ?? (ready ? 'Checking for duplicates…' : 'Connect to check for duplicates.')}
        </p>
      )}

      <div role="group" aria-label="Rows by state" className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
        {TABS.map(({ group, label }) => (
          <button
            key={group}
            type="button"
            aria-pressed={tab === group}
            onClick={() => {
              setTab(group);
              setHeld({});
              setSelected(new Set());
            }}
            className="min-h-11 rounded px-1 text-sm aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
          >
            {label} ({rows.filter((row) => place(row) === group).length})
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 rounded-lg bg-surface p-3">
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={shown.length > 0 && chosen.size === shown.length}
            onChange={(event) => setSelected(new Set(event.target.checked ? shown.map((row) => row.key) : []))}
          />
          Select all shown
        </label>
        <div className="flex gap-2">
          <select
            aria-label="Category for selected rows"
            value={bulk}
            onChange={(event) => setBulk(event.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded border border-muted bg-surface px-3"
          >
            <option value="" disabled>
              Category for selected rows
            </option>
            <optgroup label="Expense">
              <CategoryOptions categories={categories} type="expense" />
            </optgroup>
            <optgroup label="Income">
              <CategoryOptions categories={categories} type="income" />
            </optgroup>
          </select>
          <button
            type="button"
            disabled={bulk === '' || chosen.size === 0}
            onClick={assign}
            className="min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50"
          >
            Assign
          </button>
        </div>
        <p className="text-sm text-muted">An expense category applies to expense rows only, an income category to income rows.</p>
      </div>

      <PreviewTable
        rows={shown}
        categories={categories}
        selected={chosen}
        onSelect={(key, on) =>
          setSelected((all) => {
            const next = new Set(all);
            if (on) next.add(key);
            else next.delete(key);
            return next;
          })
        }
        onInclude={include}
        onCategory={(index, category) => {
          release([rows[index].key]);
          change(index, { category });
        }}
        onEdit={edit}
      />

      {shown.length === 0 && <p className="text-muted">Nothing here.</p>}

      <ConfirmButton
        count={included.length}
        blocked={blocked}
        onConfirm={() => {
          const { rows: sent, leftOut } = composeImport(rows);
          onConfirm(sent, leftOut);
        }}
      />
    </div>
  );
}
