import { type FormEvent, useState } from 'react';
import { useCategories } from '../../data/useReferenceData';
import { type NewTransaction, useAddTransaction } from '../../data/useTransactions';
import { isDay, todayLocal } from '../../lib/dates';
import { formatAmount, formatEUR, parseLocaleAmount } from '../../lib/money';
import { Toast } from '../../ui/Toast';
import { CategoryGrid } from './CategoryGrid';
import { DateStepper } from './DateStepper';
import { type Suggestion, useNoteSuggestions } from './useNoteSuggestions';
import { useUndo } from './useUndo';

const TYPES = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
] as const;

// The longest note the server accepts.
const MAX_NOTE = 1000;

export function InputForm({ defaultDate }: { defaultDate?: string }) {
  const [type, setType] = useState<NewTransaction['type']>('expense');
  const [date, setDate] = useState(() => (defaultDate && isDay(defaultDate) ? defaultDate : todayLocal()));
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const { mutateAsync } = useAddTransaction();
  const { data: categories } = useCategories();
  // Suggestions show while the note is being typed, until one is picked or the note is left.
  const [suggesting, setSuggesting] = useState(false);
  // Nothing is searched while no list is wanted.
  const suggestions = useNoteSuggestions(suggesting ? note : '', type);

  const pick = (suggestion: Suggestion) => {
    setNote(suggestion.note);
    setAmount(formatAmount(suggestion.amountCents));
    // An archived category is not in the grid, so it is not chosen unseen.
    const usable = categories?.some((c) => c.id === suggestion.category && !c.archived);
    setCategory(usable ? suggestion.category : null);
    setSuggesting(false);
  };
  const { toast, error: undoError, offer, retract } = useUndo();

  const cents = parseLocaleAmount(amount);
  const amountOk = cents !== null && cents > 0;
  // Nothing is said about a form nobody has started on.
  const started = amount !== '' || category !== null;
  const problem = !isDay(date)
    ? 'Choose a date.'
    : started && !amountOk
      ? 'Enter an amount greater than 0, like 12,50.'
      : started && !category
        ? 'Choose a category.'
        : null;
  const complete = isDay(date) && amountOk && category !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!complete) return;
    const entry = { date, type, amountCents: cents, category, note: note.trim() };
    // Cleared at once, without waiting for the server. A refused entry is named, to type it again.
    setAmount('');
    setNote('');
    setCategory(null);
    setRefused(null);
    const id = crypto.randomUUID();
    offer(id, `Added ${formatEUR(entry.amountCents)}`);
    mutateAsync({ ...entry, id }).catch((error: Error) => {
      retract(id);
      setRefused(`Not saved: ${formatEUR(entry.amountCents)} ${entry.note} (${error.message})`);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <h1 className="sr-only">Input</h1>
      <div role="group" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1">
        {TYPES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            onClick={() => {
              if (value === type) return;
              setType(value);
              setCategory(null);
            }}
            className="min-h-11 rounded aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
          >
            {label}
          </button>
        ))}
      </div>
      <DateStepper value={date} onChange={setDate} />
      <div
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSuggesting(false);
        }}
      >
        <label className="flex flex-col gap-1">
          <span>Note</span>
          <input
            type="text"
            value={note}
            maxLength={MAX_NOTE}
            autoComplete="off"
            onChange={(event) => {
              setNote(event.target.value);
              setSuggesting(true);
            }}
            className="min-h-11 rounded border border-muted bg-surface px-3"
          />
        </label>
        {suggestions.length > 0 && (
          // Keeps the focus in the note, so a tap does not close the list before it counts.
          <ul aria-label="Suggestions" onMouseDown={(event) => event.preventDefault()} className="rounded bg-surface">
            {suggestions.map((suggestion) => (
              <li key={suggestion.note}>
                <button
                  type="button"
                  onClick={() => pick(suggestion)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left"
                >
                  <span className="truncate">{suggestion.note}</span>
                  <span className="shrink-0 text-muted">
                    {categories?.find((c) => c.id === suggestion.category)?.name} {formatEUR(suggestion.amountCents)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <label className="flex flex-col gap-1">
        <span>Amount</span>
        <span className="flex min-h-11 items-center gap-2 rounded border border-muted bg-surface px-3">
          <span>€</span>
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-xl"
          />
        </span>
      </label>
      <CategoryGrid type={type} selected={category} onSelect={setCategory} editTile />
      {[refused, undoError, problem].map(
        (message) =>
          message && (
            <p key={message} role="alert" className="text-expense">
              {message}
            </p>
          ),
      )}
      <button
        type="submit"
        disabled={!complete}
        className="min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50"
      >
        Add
      </button>
      <Toast {...toast} />
    </form>
  );
}
