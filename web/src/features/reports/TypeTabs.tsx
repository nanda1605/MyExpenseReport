import { type ReportType, TYPES } from './types';

export function TypeTabs({ value, onChange }: { value: ReportType['value']; onChange(next: ReportType['value']): void }) {
  return (
    <div role="group" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1">
      {TYPES.map((type) => (
        <button
          key={type.value}
          type="button"
          aria-pressed={value === type.value}
          onClick={() => onChange(type.value)}
          className="min-h-11 rounded aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
        >
          {type.label}
        </button>
      ))}
    </div>
  );
}
