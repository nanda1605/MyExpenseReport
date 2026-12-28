import { formatLocalDate, isDay, parseLocalDate } from '../../lib/dates';

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });

function shift(date: string, days: number) {
  const day = parseLocalDate(date);
  day.setDate(day.getDate() + days);
  return formatLocalDate(day);
}

export function DateStepper({ value, onChange }: { value: string; onChange(date: string): void }) {
  const valid = isDay(value);
  const arrow = (days: number, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={!valid}
      onClick={() => onChange(shift(value, days))}
      className="min-h-11 min-w-11 rounded bg-surface text-2xl disabled:opacity-50"
    >
      {sign}
    </button>
  );

  return (
    <div>
      <div className="flex items-center gap-2">
        {arrow(-1, 'Previous day', '‹')}
        <input
          type="date"
          aria-label="Date"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-11 flex-1 rounded border border-muted bg-surface px-3"
        />
        {arrow(1, 'Next day', '›')}
      </div>
      <p className="text-center text-sm text-muted">{valid ? weekday.format(parseLocalDate(value)) : ' '}</p>
    </div>
  );
}
