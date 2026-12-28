import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PendingImport } from '../../data/useImportActions';

const primary = 'min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50';
const link = 'min-h-11 self-start text-accent';

// Under the preview. `blocked` says why the rows cannot be sent yet.
export function ConfirmButton({ count, blocked, onConfirm }: { count: number; blocked: string | null; onConfirm(): void }) {
  return (
    <div className="flex flex-col gap-2">
      {blocked && <p className="text-expense">{blocked}</p>}
      <button type="button" disabled={blocked !== null || count === 0} onClick={onConfirm} className={primary}>
        Import {count} {count === 1 ? 'row' : 'rows'}
      </button>
    </div>
  );
}

// Failures after which nothing was written. After any other it may have been.
const REFUSALS = ['VALIDATION', 'NOT_FOUND', 'UNKNOWN_ACTION', 'NOT_SENT'];

interface Props {
  pending: PendingImport;
  sending: boolean;
  ready: boolean;
  backLabel: string;
  onRetry(): void; // sends the same request again
  onBack(): void; // after a refusal
  onDone(): void; // after success, or on giving up
}

// What became of a confirmed import.
export function ConfirmStep({ pending, sending, ready, backLabel, onRetry, onBack, onDone }: Props) {
  const [givingUp, setGivingUp] = useState(false);
  const { result, error, leftOut } = pending;

  if (sending) return <p role="status">Importing…</p>;
  if (result) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="font-medium">
          {result.added} added, {result.skipped + leftOut} skipped.
        </p>
        <Link to="history" className={`${link} flex items-center`}>
          Import history
        </Link>
        <button type="button" onClick={onDone} className={primary}>
          Import another file
        </button>
      </div>
    );
  }
  if (REFUSALS.includes(error?.code ?? '')) {
    return (
      <div className="flex flex-col gap-3">
        <p role="alert" className="text-expense">
          {error!.code === 'UNKNOWN_ACTION' ? 'The server has to be updated before it can import.' : error!.message}
        </p>
        <p>Nothing was imported.</p>
        <button type="button" onClick={onBack} className={primary}>
          {backLabel}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p role="alert" className="text-expense">
        {/* No error: the app was closed before an answer came. */}
        {error?.message ?? 'The import was not confirmed.'}
      </p>
      <p>The rows may or may not have arrived. Trying again cannot add them twice.</p>
      {!ready && <p className="text-muted">Import needs a connection.</p>}
      <button type="button" disabled={!ready} onClick={onRetry} className={primary}>
        Try again
      </button>
      {givingUp ? (
        <div className="flex flex-col gap-2 rounded-lg bg-surface p-3">
          <p>Check the import history first. Importing this file again could add rows twice.</p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setGivingUp(false)} className="min-h-11 px-2 text-accent">
              Keep trying
            </button>
            <button type="button" onClick={onDone} className="min-h-11 px-2 text-expense">
              Yes, give up
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setGivingUp(true)} className={link}>
          Give up
        </button>
      )}
    </div>
  );
}
