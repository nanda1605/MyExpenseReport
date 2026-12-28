import { useIsMutating } from '@tanstack/react-query';
import { useState } from 'react';
import { useData } from '../../data/useData';
import { useUndoImport } from '../../data/useImportActions';
import { useImports } from '../../data/useReferenceData';
import type { ImportBatch } from '../../domain/types';
import { useOnline } from '../../lib/useOnline';
import { MemberChip } from '../../ui/MemberChip';

const action = 'min-h-11 min-w-11 rounded px-2 text-accent disabled:opacity-40';

export function ImportHistory() {
  const { data, error } = useImports();
  const signedIn = useData().ready;
  const online = useOnline();
  const ready = signedIn && online;
  const undo = useUndoImport();
  // Includes an undo started before the screen was left and opened again.
  const undoing = useIsMutating({ mutationKey: ['undoImport'] }) > 0;
  const [asking, setAsking] = useState<string | null>(null);

  const row = (batch: ImportBatch) => (
    <li key={batch.batchId} className="flex flex-col gap-1 border-b border-bg p-3 last:border-0">
      <p className="break-all font-medium">{batch.filename}</p>
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        {new Date(batch.importedAt).toLocaleDateString('de-DE')}
        <MemberChip email={batch.importedBy} name="" />
      </p>
      <p className="text-sm">
        {batch.rowCount} added, {batch.skippedDuplicates} skipped
      </p>
      {batch.status === 'undone' ? (
        <p className="text-sm text-muted">Undone</p>
      ) : asking === batch.batchId ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto">Remove the transactions of this import?</span>
          <button type="button" autoFocus onClick={() => setAsking(null)} className={action}>
            Keep
          </button>
          <button
            type="button"
            disabled={!ready || undoing}
            onClick={() => {
              setAsking(null);
              undo.mutate({ batchId: batch.batchId });
            }}
            className={`${action} text-expense`}
          >
            Yes, undo
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-label={`Undo ${batch.filename}`}
          disabled={!ready || undoing}
          onClick={() => setAsking(batch.batchId)}
          className={`${action} self-end`}
        >
          Undo
        </button>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Import history</h1>
      {!data ? (
        error ? (
          <p role="alert" className="text-expense">
            {error.message}
          </p>
        ) : (
          <p role="status" className="text-muted">
            {ready ? 'Loading…' : 'Connect to load the history.'}
          </p>
        )
      ) : (
        <>
          {!ready && <p className="text-muted">Connect to undo an import.</p>}
          {undo.error && (
            <p role="alert" className="text-expense">
              {undo.error.message}
            </p>
          )}
          {undo.data && (
            <p role="status">
              {undo.data.removed} {undo.data.removed === 1 ? 'transaction' : 'transactions'} removed.
            </p>
          )}
          {data.length === 0 ? (
            <p className="text-muted">Nothing has been imported yet.</p>
          ) : (
            <ul aria-label="Imports" className="rounded-lg bg-surface">
              {data.map(row)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
