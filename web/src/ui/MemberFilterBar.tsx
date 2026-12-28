import type { MemberFilter } from '../domain/memberFilter';
import { MEMBER_OPTIONS } from './memberOptions';

export function MemberFilterBar({ value, onChange }: { value: MemberFilter; onChange(next: MemberFilter): void }) {
  return (
    <div role="group" aria-label="Member" className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
      {MEMBER_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className="min-h-11 rounded aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
