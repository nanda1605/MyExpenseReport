import { type FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { useDeleteTrade, useSaveTrade, useShares } from '../../data/useShares';
import { formatNumber, parseNumber, quantityFor, type SharesData, type Trade, tradeTotal } from '../../domain/shares';
import { todayLocal } from '../../lib/dates';
import { formatAmount, formatEUR, parseLocaleAmount } from '../../lib/money';
import { action, choice, field, primary, shortDate, SharesHeader, SharesWaiting } from './common';

const DEFAULT_FEE = '0,99';
const PAGE = 20;

const newest = (a: Trade, b: Trade) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

function Field(props: { label: string; value: string; onChange(value: string): void; onBlur?(): void; type?: string; list?: string }) {
  return (
    <label className="flex min-w-0 flex-col">
      <span className="text-sm text-muted">{props.label}</span>
      <input
        type={props.type ?? 'text'}
        inputMode={props.type || props.list ? undefined : 'decimal'}
        list={props.list}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        onBlur={props.onBlur}
        className={field}
      />
    </label>
  );
}

// `trade` is the one being changed; without it the form adds one.
function TradeForm({ data, trade, share, onDone }: { data: SharesData; trade?: Trade; share: string; onDone(): void }) {
  const { user } = useAuth();
  const { ready } = useData();
  const save = useSaveTrade();

  // What the last trade of a share tells about the next one.
  const habits = (securityId: string) => {
    const last = data.trades.filter((t) => t.securityId === securityId).sort(newest)[0];
    return { account: last?.account ?? user?.displayName ?? '', fee: last ? formatAmount(last.feeCents) : DEFAULT_FEE };
  };

  // Kept until the save succeeds, so that trying again after a lost reply cannot add it twice.
  const [id, setId] = useState(() => trade?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState<Trade['kind']>(trade?.kind ?? 'buy');
  const [securityId, setSecurityId] = useState(trade?.securityId ?? share);
  const [date, setDate] = useState(trade?.date ?? todayLocal());
  const [account, setAccount] = useState(() => trade?.account ?? habits(share).account);
  const [fee, setFee] = useState(() => (trade ? formatAmount(trade.feeCents) : habits(share).fee));
  const [price, setPrice] = useState(trade ? formatNumber(trade.price) : '');
  // Null or empty while not typed: then it follows from the other fields.
  const [quantity, setQuantity] = useState(trade ? formatNumber(trade.quantity) : null);
  const [total, setTotal] = useState(trade ? formatAmount(trade.totalCents) : null);

  const priceValue = parseNumber(price);
  const feeCents = fee.trim() === '' ? 0 : parseLocaleAmount(fee);
  const typedTotal = total?.trim() ? parseLocaleAmount(total) : null;
  const quantityValue =
    quantity?.trim() ? parseNumber(quantity) : typedTotal && priceValue ? quantityFor(typedTotal, priceValue) : null;
  const totalCents =
    total?.trim() ? typedTotal : quantityValue && priceValue && feeCents !== null ? tradeTotal(kind, quantityValue, priceValue, feeCents) : null;

  const complete =
    securityId !== '' && date !== '' && account.trim() !== '' && !!quantityValue && !!priceValue &&
    feeCents !== null && feeCents >= 0 && totalCents !== null && totalCents > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!complete || save.isPending || !ready) return;
    try {
      await save.mutateAsync({ id, date, securityId, kind, quantity: quantityValue, price: priceValue, feeCents, totalCents, account: account.trim() });
    } catch {
      return; // shown below
    }
    if (trade) return onDone();
    setId(crypto.randomUUID());
    setQuantity(null);
    setTotal(null);
    setPrice('');
  };

  const accounts = [...new Set(data.trades.map((t) => t.account))].sort();

  return (
    <form aria-label={trade ? 'Edit trade' : 'New trade'} onSubmit={submit} className="flex flex-col gap-3">
      <div role="group" aria-label="Buy or sell" className="flex gap-2">
        {(['buy', 'sell'] as const).map((value) => (
          <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={choice(kind === value)}>
            {value === 'buy' ? 'Buy' : 'Sell'}
          </button>
        ))}
      </div>
      <label className="flex flex-col">
        <span className="text-sm text-muted">Share</span>
        <select
          value={securityId}
          onChange={(event) => {
            setSecurityId(event.target.value);
            if (trade) return;
            const next = habits(event.target.value);
            setAccount(next.account);
            setFee(next.fee);
          }}
          className={field}
        >
          <option value="" disabled>
            Choose a share
          </option>
          {[...data.securities]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <Link to="/shares/share" className="flex min-h-11 items-center self-start font-semibold text-accent">
        + New share
      </Link>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" type="date" value={date} onChange={setDate} />
        <Field label="Account" list="share-accounts" value={account} onChange={setAccount} />
        <Field label="Quantity" value={quantity ?? (quantityValue ? formatNumber(quantityValue) : '')} onChange={setQuantity} onBlur={() => setQuantity((typed) => typed?.trim() ? typed : null)} />
        <Field label="Price per share (€)" value={price} onChange={setPrice} />
        <Field label="Fee (€)" value={fee} onChange={setFee} />
        <Field label={kind === 'buy' ? 'Total paid (€)' : 'Total received (€)'} value={total ?? (totalCents ? formatAmount(totalCents) : '')} onChange={setTotal} onBlur={() => setTotal((typed) => typed?.trim() ? typed : null)} />
      </div>
      <datalist id="share-accounts">
        {accounts.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <p className="text-sm text-muted">
        The total includes the fee. For a savings purchase, type the amount debited. Write numbers with a comma: 0,689.
      </p>
      {save.error && (
        <p role="alert" className="text-expense">
          {save.error.message}
        </p>
      )}
      {!ready && <p className="text-muted">Connect to save.</p>}
      <div className="flex justify-end gap-2">
        {trade && (
          <button type="button" onClick={onDone} className={action}>
            Cancel
          </button>
        )}
        <button type="submit" disabled={!complete || save.isPending || !ready} className={`${primary} flex-1`}>
          Save
        </button>
      </div>
    </form>
  );
}

function TradeList({ data, onEdit }: { data: SharesData; onEdit(id: string): void }) {
  const { ready } = useData();
  const remove = useDeleteTrade();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const sorted = [...data.trades].sort(newest);
  const name = (id: string) => data.securities.find((s) => s.id === id)?.name ?? 'Unknown share';

  if (sorted.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">Recent trades</h2>
      {remove.error && (
        <p role="alert" className="text-expense">
          {remove.error.message}
        </p>
      )}
      <ul aria-label="Recent trades" className="flex flex-col gap-2">
        {sorted.slice(0, shown).map((t) => {
          const label = `${name(t.securityId)} of ${shortDate(t.date)}`;
          return (
            <li key={t.id} className="rounded-lg bg-surface px-3 py-2">
              <p>
                {name(t.securityId)} · {formatEUR(t.totalCents)}
              </p>
              <p className="text-sm text-muted">
                {shortDate(t.date)} · {t.kind === 'buy' ? 'Buy' : 'Sell'} {formatNumber(t.quantity)} × {formatNumber(t.price)} · {t.account}
              </p>
              {deleting === t.id ? (
                <div className="flex items-center justify-end gap-2">
                  <span className="mr-auto">Delete this trade?</span>
                  <button type="button" autoFocus onClick={() => setDeleting(null)} className={action}>
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={!ready || remove.isPending}
                    onClick={() => {
                      setDeleting(null);
                      remove.mutate({ id: t.id });
                    }}
                    className={`${action} text-expense`}
                  >
                    Yes, delete
                  </button>
                </div>
              ) : (
                <div className="flex justify-end gap-1">
                  <button type="button" aria-label={`Edit ${label}`} onClick={() => onEdit(t.id)} className={action}>
                    Edit
                  </button>
                  <button type="button" aria-label={`Delete ${label}`} disabled={!ready} onClick={() => setDeleting(t.id)} className={`${action} text-expense`}>
                    Delete
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {sorted.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className={action}>
          Show more
        </button>
      )}
    </section>
  );
}

export function TradeScreen() {
  const { data, error } = useShares();
  const [params, setParams] = useSearchParams();
  const trade = data?.trades.find((t) => t.id === params.get('trade'));

  return (
    <div className="flex flex-col gap-3">
      <SharesHeader />
      {!data ? (
        <SharesWaiting error={error} />
      ) : (
        <>
          <TradeForm key={trade?.id ?? 'new'} data={data} trade={trade} share={params.get('share') ?? ''} onDone={() => setParams({})} />
          <TradeList
            data={data}
            onEdit={(id) => {
              setParams({ trade: id });
              window.scrollTo?.(0, 0);
            }}
          />
        </>
      )}
    </div>
  );
}
