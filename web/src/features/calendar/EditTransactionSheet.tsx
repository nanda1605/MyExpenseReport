import { type FormEvent, type RefObject, useEffect, useState } from 'react';
import type { TransactionPatch } from '../../data/offlineQueue';
import type { Transaction } from '../../domain/transaction';
import { isDay } from '../../lib/dates';
import { parseSum } from '../../lib/money';
import { AmountField } from '../../ui/AmountField';
import { CategoryGrid } from '../input/CategoryGrid';
import { bare } from './amounts';
import { useModalFocus } from './useModalFocus';

const TYPES = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
] as const;

const FIELD = 'min-h-11 rounded border border-muted bg-bg px-3';
const BUTTON = 'min-h-11 flex-1 rounded px-3 font-medium';

interface Props {
  transaction: Transaction;
  returnTo: RefObject<HTMLElement | null>; // focused on closing
  onSave(patch: TransactionPatch): void;
  onDelete(): void;
  onClose(): void;
}

export function EditTransactionSheet({ transaction, returnTo, onSave, onDelete, onClose }: Props) {
  const [type, setType] = useState(transaction.type);
  const [date, setDate] = useState(transaction.date);
  const [amount, setAmount] = useState(() => bare(transaction.amountCents));
  const [note, setNote] = useState(transaction.note);
  const [category, setCategory] = useState<string | null>(transaction.category);
  const [confirming, setConfirming] = useState<boolean>(); // undefined until first asked
  const dialog = useModalFocus<HTMLDivElement>(returnTo);

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const cents = parseSum(amount);
  const complete = isDay(date) && cents !== null && cents > 0 && category !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!complete) return;
    // Only what changed, so that an edit does not undo the partner's change to another field.
    // An untouched note stays as stored, spaces and all.
    const next = { date, type, amountCents: cents, category, note: note === transaction.note ? note : note.trim() };
    const patch = Object.fromEntries(
      Object.entries(next).filter(([key, value]) => value !== transaction[key as keyof typeof next]),
    ) as TransactionPatch;
    if (Object.keys(patch).length === 0) onClose();
    else onSave(patch);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-scrim/50">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Edit entry"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-lg bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div role="group" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-bg p-1">
            {TYPES.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => {
                  if (value === type) return;
                  setType(value);
                  // A category belongs to one type.
                  setCategory(value === transaction.type ? transaction.category : null);
                }}
                className="min-h-11 rounded aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
              >
                {label}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
          </label>
          <AmountField label="Amount (€)" value={amount} onChange={setAmount} className="bg-bg" />
          <label className="flex flex-col gap-1">
            <span>Note</span>
            <input type="text" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={FIELD} />
          </label>
          <CategoryGrid type={type} selected={category} onSelect={setCategory} />
          {confirming ? (
            <div key="confirm" className="flex flex-wrap items-center gap-2">
              <p className="w-full">Delete this entry?</p>
              <button type="button" autoFocus onClick={() => setConfirming(false)} className={BUTTON}>
                Keep
              </button>
              <button type="button" onClick={onDelete} className={`${BUTTON} bg-expense text-surface`}>
                Yes, delete
              </button>
            </div>
          ) : (
            <div key="actions" className="flex gap-2">
              <button type="button" autoFocus={confirming === false} onClick={() => setConfirming(true)} className={`${BUTTON} text-expense`}>
                Delete
              </button>
              <button type="button" onClick={onClose} className={BUTTON}>
                Cancel
              </button>
              <button type="submit" disabled={!complete} className={`${BUTTON} bg-accent text-surface disabled:opacity-50`}>
                Save
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
