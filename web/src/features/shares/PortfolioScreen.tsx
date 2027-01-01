import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../data/useData';
import { useShares } from '../../data/useShares';
import { formatNumber, formatPrice, type Holding, holdings, totals } from '../../domain/shares';
import { formatEUR } from '../../lib/money';
import { action, choice, shortDate, SharesHeader, SharesWaiting } from './common';

const signed = (cents: number) => `${cents > 0 ? '+' : ''}${formatEUR(cents)}`;
// The sign says it too, so the colour is not alone.
const colour = (cents: number | null) => (cents === null ? 'text-muted' : cents < 0 ? 'text-expense' : 'text-gain');
const percentage = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' });

const TYPES = [
  { value: 'all', label: 'All' },
  { value: 'stock', label: 'Stock' },
  { value: 'etf', label: 'ETF' },
] as const;

function Figure({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`text-xl font-semibold ${className}`}>{value}</dd>
    </div>
  );
}

function Choices<T extends string>(props: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange(value: T): void }) {
  return (
    <div role="group" aria-label={props.label} className="flex flex-wrap gap-2">
      {props.options.map(({ value, label }) => (
        <button key={value} type="button" aria-pressed={value === props.value} onClick={() => props.onChange(value)} className={choice(value === props.value)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Details({ holding }: { holding: Holding }) {
  const { security, price, valueCents } = holding;
  const facts = [
    ['Type', security.type === 'etf' ? 'ETF' : 'Stock'],
    ['Quantity', formatNumber(holding.quantity)],
    [holding.typed ? 'Price you typed' : 'Current price', price === null ? 'No price' : formatPrice(price)],
    ['Current value', valueCents === null ? '–' : formatEUR(valueCents)],
    ['Invested', formatEUR(holding.investedCents)],
    ['No-loss price', formatPrice(holding.noLossPrice)],
  ];
  return (
    <div className="flex flex-col gap-2 border-t border-bg px-3 py-2">
      <dl className="grid grid-cols-2 gap-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <ul aria-label={`Trades of ${security.name}`} className="text-sm">
        {holding.trades.map((t) => (
          <li key={t.id} className="flex justify-between gap-2 border-t border-bg py-1">
            <span>
              {shortDate(t.date)} · {t.kind === 'buy' ? 'Buy' : 'Sell'} {formatNumber(t.quantity)} × {formatNumber(t.price)}
            </span>
            <span className="whitespace-nowrap">{formatEUR(t.totalCents)}</span>
          </li>
        ))}
      </ul>
      <Link to={`/shares/share?id=${security.id}`} className={`${action} flex items-center self-start`}>
        Edit share
      </Link>
    </div>
  );
}

export function PortfolioScreen() {
  const { data, error, dataUpdatedAt, isFetching, refetch } = useShares();
  const { ready } = useData();
  const [account, setAccount] = useState('');
  const [type, setType] = useState<(typeof TYPES)[number]['value']>('all');
  const [open, setOpen] = useState<string | null>(null);

  if (!data) {
    return (
      <div className="flex flex-col gap-3">
        <SharesHeader />
        <SharesWaiting error={error} />
      </div>
    );
  }

  const accounts = [...new Set(data.trades.map((t) => t.account))].sort();
  // A chosen account may have lost its last trade.
  const chosen = accounts.includes(account) ? account : '';
  const all = holdings(data, chosen || undefined).filter((h) => type === 'all' || h.security.type === type);
  const held = all.filter((h) => h.quantity > 0);
  const sum = totals(all);

  return (
    <div className="flex flex-col gap-3">
      <SharesHeader />
      {error && (
        <p role="alert" className="text-expense">
          {error.message}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-surface p-4">
        <Figure label="Invested" value={formatEUR(sum.investedCents)} />
        <Figure label="Current value" value={formatEUR(sum.valueCents)} />
        <Figure label="Profit" value={signed(sum.profitCents)} className={colour(sum.profitCents)} />
        <Figure label="Percentage" value={sum.percent === null ? '–' : percentage.format(sum.percent / 100)} className={colour(sum.profitCents)} />
        {sum.realisedCents !== 0 && <Figure label="Profit from sales" value={signed(sum.realisedCents)} className={colour(sum.realisedCents)} />}
      </dl>
      {sum.unpriced > 0 && (
        <p className="text-sm text-muted">
          {sum.unpriced === 1 ? '1 share has no price and is' : `${sum.unpriced} shares have no price and are`} not in these totals.
        </p>
      )}
      {accounts.length > 1 && (
        <Choices label="Account" options={[{ value: '', label: 'Everyone' }, ...accounts.map((a) => ({ value: a, label: a }))]} value={chosen} onChange={setAccount} />
      )}
      <Choices<(typeof TYPES)[number]['value']> label="Type" options={TYPES} value={type} onChange={setType} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted">
          Loaded {new Date(dataUpdatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
        </span>
        <button type="button" disabled={!ready || isFetching} onClick={() => void refetch()} className={`${action} font-semibold`}>
          Refresh
        </button>
      </div>
      {held.length === 0 ? (
        <p className="text-muted">
          No shares held.{' '}
          <Link to="/shares/input" className="inline-flex min-h-11 items-center text-accent">
            Add a trade
          </Link>
        </p>
      ) : (
        <ul aria-label="Holdings" className="flex flex-col gap-2">
          {held.map((h) => {
            const expanded = open === h.security.id;
            return (
              <li key={h.security.id} className="rounded-lg bg-surface">
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : h.security.id)} className="flex min-h-12 w-full items-center gap-2 px-3 text-left">
                  <span className="min-w-0 flex-1 font-semibold">{h.security.name}</span>
                  <span className={`whitespace-nowrap font-semibold ${colour(h.profitCents)}`}>
                    {h.profitCents === null ? 'No price' : signed(h.profitCents)}
                  </span>
                  <span aria-hidden="true" className="w-4 text-muted">
                    {expanded ? '▾' : '▸'}
                  </span>
                </button>
                {expanded && <Details holding={h} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
