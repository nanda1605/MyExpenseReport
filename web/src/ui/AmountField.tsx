import { useId, useRef } from 'react';
import { formatEUR, parseSum } from '../lib/money';

interface Props {
  label: string;
  value: string;
  onChange(value: string): void;
  className: string; // of the box around the input
  prefix?: string;
  inline?: boolean; // the label beside the field, not above it
}

// An amount, or several to add up, such as 12,50+3. The plus has a button of its own, as the number
// pad of an iPhone has none.
export function AmountField({ label, value, onChange, className, prefix, inline }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const total = value.includes('+') ? parseSum(value) : null;

  const plus = () => {
    input.current?.focus();
    // Typing goes on at the end: a caret left inside an earlier amount would change that one. A changed
    // value puts it there by itself; an unchanged one does not.
    input.current?.setSelectionRange(value.length, value.length);
    if (value.trim() !== '' && !value.trim().endsWith('+')) onChange(`${value}+`);
  };

  return (
    <div className="flex flex-col gap-1">
      {!inline && <label htmlFor={id}>{label}</label>}
      <div className="flex items-center gap-2">
        {inline && (
          <label htmlFor={id} className="w-16 shrink-0">
            {label}
          </label>
        )}
        <div className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded border border-muted px-3 ${className}`}>
          {prefix && <span aria-hidden="true">{prefix}</span>}
          <input
            ref={input}
            id={id}
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="min-h-11 min-w-0 flex-1 bg-transparent"
          />
        </div>
        <button
          type="button"
          aria-label="Add another amount"
          // Keeps the keyboard open.
          onMouseDown={(event) => event.preventDefault()}
          onClick={plus}
          className="min-h-11 min-w-11 rounded border border-muted text-xl text-accent"
        >
          +
        </button>
      </div>
      {/* Under the field, past a label that stands beside it. */}
      {total !== null && <p className={`text-muted ${inline ? 'pl-[4.5rem]' : ''}`}>= {formatEUR(total)}</p>}
    </div>
  );
}
