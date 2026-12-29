// The budgets of a month, with what is spent against them (task 5.1). For the whole family.
import { useIsMutating } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ApiError } from '../../api/client';
import { useBudgets, useSaveBudget } from '../../data/useBudgets';
import { useData } from '../../data/useData';
import { useCategories } from '../../data/useReferenceData';
import { useMonthTransactions } from '../../data/useTransactions';
import { type BudgetProgress, budgetProgress } from '../../domain/budget';
import { byName } from '../../domain/byName';
import type { Category } from '../../domain/types';
import { addMonths, parseLocalDate, shownMonth } from '../../lib/dates';
import { formatAmount, formatEUR, parseLocaleAmount } from '../../lib/money';
import { useOnline } from '../../lib/useOnline';

const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const field = 'min-h-11 rounded border border-muted bg-surface px-3';

const why = (error: Error) =>
  error instanceof ApiError && error.code === 'UNKNOWN_ACTION'
    ? 'The server has to be updated before budgets work.'
    : error.message;

function Row({ progress, category, locked, onEdit }: { progress: BudgetProgress; category?: Category; locked: boolean; onEdit(): void }) {
  const { spentCents, budgetCents, ratio, over } = progress;
  const name = category?.name ?? progress.category;
  const percent = Math.min(100, Math.round(ratio * 100));

  return (
    <li aria-label={name} className="flex flex-col gap-1 border-b border-bg p-3 last:border-0">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">
          <span aria-hidden="true">{category?.icon} </span>
          {name}
        </span>
        <button type="button" aria-label={`Edit ${name}`} disabled={locked} onClick={onEdit} className="min-h-11 min-w-11 px-2 text-accent disabled:opacity-50">
          Edit
        </button>
      </div>
      <div
        role="progressbar"
        aria-label={`${name} budget used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-3 overflow-hidden rounded bg-bg"
      >
        <div className={`h-full ${over ? 'bg-expense' : 'bg-accent'}`} style={{ width: `${percent}%` }} />
      </div>
      <p className="flex flex-wrap justify-between gap-x-2 text-sm">
        <span className="text-muted">
          {formatEUR(spentCents)} of {formatEUR(budgetCents)}
        </span>
        {/* In words, not by colour alone. */}
        <span className={over ? 'font-semibold text-expense' : 'text-muted'}>
          {over ? `Over by ${formatEUR(spentCents - budgetCents)}` : `${formatEUR(budgetCents - spentCents)} left`}
        </span>
      </p>
    </li>
  );
}

export function BudgetScreen() {
  const { ready } = useData();
  const online = useOnline();
  const [month, setMonth] = useState(() => shownMonth(null));
  const budgets = useBudgets();
  const categories = useCategories();
  const transactions = useMonthTransactions(month);
  const save = useSaveBudget();
  // One write at a time, also one sent before leaving the screen: two could arrive in either order.
  const saving = useIsMutating({ mutationKey: ['saveBudget'] }) > 0;

  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [onlyThisMonth, setOnlyThisMonth] = useState(false);

  const title = monthTitle.format(parseLocalDate(`${month}-01`));
  const byId = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const loaded = budgets.data && transactions.data;
  const rows = loaded
    ? budgetProgress(transactions.data!, budgets.data!, month).sort((a, b) => byName({ name: nameOf(a.category) }, { name: nameOf(b.category) }))
    : [];
  const offered = (categories.data ?? []).filter((c) => c.type === 'expense' && (!c.archived || c.id === category)).sort(byName);

  const cents = parseLocaleAmount(amount);
  const amountOk = cents !== null && cents >= 0;
  const canSave = ready && online && !saving;

  const clear = () => {
    setCategory('');
    setAmount('');
    setOnlyThisMonth(false);
  };

  // What is typed or being edited belongs to the month in view, so it does not move to another.
  const show = (next: string) => {
    save.reset();
    clear();
    setMonth(next);
  };

  const send = (amountCents: number) =>
    save.mutate(
      { category, month: onlyThisMonth ? month : 'default', amountCents },
      { onSuccess: clear },
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave && category && amountOk) send(cents);
  };

  const edit = (progress: BudgetProgress) => {
    save.reset();
    setCategory(progress.category);
    setAmount(formatAmount(progress.budgetCents));
    // The one that is showing: the month's own if it has one.
    setOnlyThisMonth(budgets.data!.some((b) => b.category === progress.category && b.month === month));
  };

  const step = (months: number, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={saving}
      onClick={() => show(addMonths(month, months))}
      className="min-h-11 min-w-11 rounded bg-surface text-2xl disabled:opacity-50"
    >
      {sign}
    </button>
  );

  const loadError = budgets.error ?? categories.error ?? transactions.error;

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Budget</h1>
      <div className="flex items-center gap-1">
        {step(-1, 'Previous month', '‹')}
        <h2 className="flex-1 text-center text-xl font-semibold">{title}</h2>
        {step(1, 'Next month', '›')}
      </div>

      {loadError && (
        <p role="alert" className="text-expense">
          {why(loadError)}
        </p>
      )}
      {!loaded && !loadError && (
        <p role="status" className="text-muted">
          {ready ? 'Loading…' : 'Connect to load the budgets.'}
        </p>
      )}
      {loaded && rows.length === 0 && <p className="text-muted">No budgets for this month yet.</p>}
      {rows.length > 0 && (
        <ul aria-label="Budgets" className="rounded-lg bg-surface">
          {rows.map((progress) => (
            <Row key={progress.category} progress={progress} category={byId.get(progress.category)} locked={saving} onEdit={() => edit(progress)} />
          ))}
        </ul>
      )}

      <form onSubmit={submit} aria-label="Set a budget" className="rounded-lg bg-surface p-3">
        <fieldset disabled={saving} className="flex flex-col gap-2">
          <h3 className="font-medium">Set a budget</h3>
          <label className="flex flex-col gap-1">
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)} className={field}>
              <option value="" disabled>
                Choose a category
              </option>
              {offered.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span>Budget (€)</span>
            <input type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className={field} />
          </label>
          <fieldset className="flex flex-wrap gap-x-4">
            <legend className="sr-only">Applies to</legend>
            {[
              { only: false, label: 'Every month' },
              { only: true, label: `Only ${title}` },
            ].map(({ only, label }) => (
              <label key={label} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="scope" className="size-5" checked={onlyThisMonth === only} onChange={() => setOnlyThisMonth(only)} />
                {label}
              </label>
            ))}
        </fieldset>
        {save.error && (
          <p role="alert" className="text-expense">
            {why(save.error)}
          </p>
        )}
        {!(ready && online) && <p className="text-muted">Changing budgets needs a connection.</p>}
        <button type="submit" disabled={!canSave || !category || !amountOk} className="min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50">
          Save budget
        </button>
        {rows.some((r) => r.category === category) && (
          <button type="button" disabled={!canSave} onClick={() => send(0)} className="min-h-11 text-expense disabled:opacity-50">
            Remove budget
          </button>
        )}
        </fieldset>
      </form>
    </div>
  );
}
