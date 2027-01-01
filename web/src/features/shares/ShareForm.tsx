import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../../data/useData';
import { useSaveSecurity, useShares } from '../../data/useShares';
import { formatNumber, parseNumber, type Security } from '../../domain/shares';
import { choice, field, primary, SharesWaiting } from './common';

const TICKER = /^[A-Z]{1,10}:[A-Z0-9.]{1,20}$/; // as the server checks it

function Choice<T extends string>(props: { label: string; options: [T, string][]; value: T; onChange(value: T): void }) {
  return (
    <div className="flex flex-col">
      <span className="text-sm text-muted">{props.label}</span>
      <div role="group" aria-label={props.label} className="flex gap-2">
        {props.options.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={value === props.value} onClick={() => props.onChange(value)} className={choice(value === props.value)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Form({ share }: { share?: Security }) {
  const { ready } = useData();
  const save = useSaveSecurity();
  const navigate = useNavigate();
  // Kept over a failed save, so that trying again cannot add the share twice.
  const [id] = useState(() => share?.id ?? crypto.randomUUID());
  const [name, setName] = useState(share?.name ?? '');
  const [type, setType] = useState<Security['type']>(share?.type ?? 'etf');
  const [ticker, setTicker] = useState(share?.ticker ?? '');
  const [currency, setCurrency] = useState<Security['currency']>(share?.currency ?? 'EUR');
  const [price, setPrice] = useState(share?.manualPrice ? formatNumber(share.manualPrice) : '');

  const manualPrice = price.trim() === '' ? null : parseNumber(price);
  const badTicker = ticker !== '' && !TICKER.test(ticker);
  const complete = name.trim() !== '' && !badTicker && (price.trim() === '' || !!manualPrice);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!complete || save.isPending || !ready) return;
    try {
      await save.mutateAsync({ id, name: name.trim(), type, ticker, currency, manualPrice });
    } catch {
      return; // shown below
    }
    navigate(share ? '/shares' : `/shares/input?share=${id}`);
  };

  return (
    <form aria-label={share ? 'Edit share' : 'New share'} onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col">
        <span className="text-sm text-muted">Name</span>
        <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className={field} />
      </label>
      <Choice<Security['type']> label="Type" options={[['stock', 'Stock'], ['etf', 'ETF']]} value={type} onChange={setType} />
      <label className="flex flex-col">
        <span className="text-sm text-muted">Ticker</span>
        <input
          value={ticker}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={badTicker}
          onChange={(event) => setTicker(event.target.value.toUpperCase().trim())}
          className={field}
        />
        <span className={`text-sm ${badTicker ? 'text-expense' : 'text-muted'}`}>As on Google Finance, such as ETR:SAP. Leave empty if there is none.</span>
      </label>
      <Choice<Security['currency']> label="Quoted in" options={[['EUR', 'EUR'], ['USD', 'USD']]} value={currency} onChange={setCurrency} />
      <label className="flex flex-col">
        <span className="text-sm text-muted">Price you type in (€)</span>
        <input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} className={field} />
        <span className="text-sm text-muted">Used only when there is no ticker or it returns no price.</span>
      </label>
      {save.error && (
        <p role="alert" className="text-expense">
          {save.error.message}
        </p>
      )}
      {!ready && <p className="text-muted">Connect to save.</p>}
      <button type="submit" disabled={!complete || save.isPending || !ready} className={primary}>
        Save share
      </button>
    </form>
  );
}

export function ShareFormScreen() {
  const id = useSearchParams()[0].get('id');
  const { data, error } = useShares();
  const share = data?.securities.find((s) => s.id === id);

  return (
    <div className="flex flex-col gap-3">
      <Link to={id ? '/shares' : '/shares/input'} className="flex min-h-11 items-center self-start font-semibold text-accent">
        ‹ Back
      </Link>
      <h1 className="text-2xl font-semibold">{id ? 'Edit share' : 'New share'}</h1>
      {/* The form takes its starting values once, so they must be there. */}
      {id && !share ? data ? <p className="text-muted">No such share.</p> : <SharesWaiting error={error} /> : <Form key={id ?? 'new'} share={share} />}
    </div>
  );
}
