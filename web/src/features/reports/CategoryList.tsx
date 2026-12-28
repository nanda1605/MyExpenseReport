import type { CategoryShare } from '../../domain/reports';
import { formatEUR } from '../../lib/money';

export interface NamedShare extends CategoryShare {
  name: string;
  icon: string;
  color: string;
}

interface Props {
  shares: NamedShare[];
  focused?: string | null; // Category.id of the row to focus as it appears
  onOpen(category: string): void;
}

// The legend of the donut: in words, with the colour beside each.
export function CategoryList({ shares, focused, onOpen }: Props) {
  return (
    <ul aria-label="By category" className="rounded-lg bg-surface px-3">
      {shares.map((share) => (
        <li key={share.category}>
          <button
            type="button"
            autoFocus={share.category === focused}
            onClick={() => onOpen(share.category)}
            className="flex min-h-12 w-full items-center gap-2 text-left"
          >
            <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: share.color }} />
            <span aria-hidden="true" className="text-2xl">
              {share.icon}
            </span>
            <span className="min-w-0 flex-1 truncate">{share.name}</span>
            <span className="tabular-nums">{formatEUR(share.totalCents)}</span>
            <span className="w-12 text-right text-sm tabular-nums text-muted">{share.percent} %</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
