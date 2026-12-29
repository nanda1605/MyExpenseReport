import type { periodSummary } from '../../domain/calendar';
import { formatEUR } from '../../lib/money';

type Summary = ReturnType<typeof periodSummary>;

const FIGURES: { key: keyof Summary; label: string; colour?: string }[] = [
  { key: 'income', label: 'Income', colour: 'text-income' },
  { key: 'expense', label: 'Expense', colour: 'text-expense' },
  { key: 'total', label: 'Total' }, // the report calls it Net
  { key: 'previousBalance', label: 'Previous balance' },
  { key: 'balance', label: 'Balance' },
];

interface Props {
  summary: Partial<Summary>;
  totalLabel?: string;
  // For figures the family's balances do not belong to, such as one member's.
  noBalances?: boolean;
}

// A figure that has not loaded is a dash, never a zero.
export function SummaryBar({ summary, totalLabel, noBalances }: Props) {
  const figures = noBalances ? FIGURES.slice(0, 3) : FIGURES;
  return (
    <dl className="grid grid-cols-6 gap-1 text-center">
      {figures.map(({ key, label, colour }, i) => {
        const cents = summary[key];
        return (
          <div key={key} className={`flex min-w-0 flex-col rounded bg-surface p-1 ${i < 3 ? 'col-span-2' : 'col-span-3'}`}>
            <dt className="text-xs text-muted">{(key === 'total' && totalLabel) || label}</dt>
            <dd className={`font-semibold tabular-nums [overflow-wrap:anywhere] ${colour ?? ''}`}>{cents === undefined ? '—' : formatEUR(cents)}</dd>
          </div>
        );
      })}
    </dl>
  );
}
