import { useState } from 'react';
import { type ColumnMapping, DATE_FORMAT_NAMES, hasExplicitDirection, isComplete } from './csv';

const field = 'min-h-11 rounded border border-muted bg-surface px-3';

interface Props {
  headers: string[];
  mapping: Partial<ColumnMapping>;
  negativeIsExpense: boolean;
  remember: boolean;
  canRemember: boolean;
  rowCount: number; // rows that can be imported with this mapping
  errors: { rowIndex: number; reason: string }[];
  onMapping(mapping: Partial<ColumnMapping>): void;
  onNegativeIsExpense(value: boolean): void;
  onRemember(value: boolean): void;
  onContinue(): void;
}

export function MappingStep(props: Props) {
  const { headers, mapping, errors } = props;
  const [split, setSplit] = useState(mapping.amount === undefined && mapping.debit !== undefined);
  // For the errors as they were when ticked: another mapping leaves other rows out.
  const [acknowledged, setAcknowledged] = useState('');
  const listed = JSON.stringify(errors);
  const unread = errors.length > 0 && acknowledged !== listed;
  const complete = isComplete(mapping);

  const column = (label: string, key: 'date' | 'note' | 'amount' | 'debit' | 'credit' | 'sign', none = 'Choose a column') => (
    <label className="flex flex-col">
      <span className="text-sm text-muted">{label}</span>
      <select
        className={field}
        value={mapping[key] ?? ''}
        onChange={(event) =>
          props.onMapping({ ...mapping, [key]: event.target.value === '' ? undefined : Number(event.target.value) })
        }
      >
        <option value="">{none}</option>
        {headers.map((name, i) => (
          <option key={i} value={i}>
            {name || `Column ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );

  const check = (label: string, checked: boolean, onChange: (value: boolean) => void, disabled = false) => (
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className="size-5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );

  const switchSplit = (value: boolean) => {
    setSplit(value);
    props.onMapping({ ...mapping, amount: undefined, sign: undefined, debit: undefined, credit: undefined });
  };

  return (
    <div className="flex flex-col gap-3">
      {column('Date column', 'date')}
      <label className="flex flex-col">
        <span className="text-sm text-muted">Date format</span>
        <select className={field} value={mapping.dateFormat ?? ''} onChange={(e) => props.onMapping({ ...mapping, dateFormat: e.target.value })}>
          {DATE_FORMAT_NAMES.map((format) => (
            <option key={format}>{format}</option>
          ))}
        </select>
      </label>
      {column('Description column', 'note')}
      {check('Money out and money in are in separate columns', split, switchSplit)}
      {split ? (
        <>
          {column('Money out column', 'debit')}
          {column('Money in column', 'credit')}
        </>
      ) : (
        <>
          {column('Amount column', 'amount')}
          {column('In/out marker column (S/H)', 'sign', 'None')}
        </>
      )}
      <label className="flex flex-col">
        <span className="text-sm text-muted">Decimal separator</span>
        <select className={field} value={mapping.decimal} onChange={(e) => props.onMapping({ ...mapping, decimal: e.target.value as ',' | '.' })}>
          <option value=",">Comma (1.234,56)</option>
          <option value=".">Point (1,234.56)</option>
        </select>
      </label>
      {!split && !hasExplicitDirection(mapping) &&
        check('Negative amounts are expenses', props.negativeIsExpense, props.onNegativeIsExpense)}
      {check('Remember for this bank', props.remember && props.canRemember, props.onRemember, !props.canRemember)}

      {complete && errors.length > 0 && (
        <section aria-label="Rows that cannot be read" className="rounded-lg bg-surface p-3">
          <p className="font-medium text-expense">{errors.length === 1 ? '1 row' : `${errors.length} rows`} cannot be read:</p>
          <ul className="max-h-40 overflow-auto text-sm">
            {errors.map(({ rowIndex, reason }) => (
              <li key={rowIndex}>
                Row {rowIndex + 1}: {reason}
              </li>
            ))}
          </ul>
          {check('Continue without these rows', !unread, (value) => setAcknowledged(value ? listed : ''))}
        </section>
      )}
      {complete && props.rowCount === 0 && <p className="text-expense">No rows to import with these columns.</p>}
      <button
        type="button"
        disabled={!complete || unread || props.rowCount === 0}
        onClick={props.onContinue}
        className="min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50"
      >
        Continue
      </button>
    </div>
  );
}
