import { useData, useQueuedOps } from '../data/useData';
import type { QueuedOp } from '../data/offlineQueue';
import { formatEUR } from '../lib/money';

function describe(op: QueuedOp) {
  if (op.action === 'addTransaction') {
    const { date, amountCents, note } = op.payload;
    return `New entry: ${date}, ${formatEUR(amountCents)} ${note}`;
  }
  if (op.action === 'deleteTransaction') return 'Deleting an entry';
  const { date, amountCents, note } = op.payload.patch;
  return ['Editing an entry:', date, amountCents && formatEUR(amountCents), note].filter(Boolean).join(' ');
}

export function DeadLetterList({ onClose }: { onClose(): void }) {
  const { queue, ready } = useData();
  const ops = useQueuedOps();
  const failed = ops.filter((op) => op.status !== 'pending');
  const waiting = ops.length - failed.length;
  const retry = async (opId: string) => {
    await queue.retry(opId);
    if (ready) await queue.flush();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-scrim/50 p-4">
      <div role="dialog" aria-modal="true" aria-label="Sync status" className="max-h-full w-full max-w-sm overflow-auto rounded-lg bg-surface p-4">
        <p className="text-muted">{waiting} waiting to be sent.</p>
        <ul>
          {failed.map((op) => (
            <li key={op.opId} className="mt-3">
              <p>{describe(op)}</p>
              <p className="text-sm text-expense">{op.lastError ?? 'Waiting on an earlier failed change'}</p>
              <div className="flex justify-end gap-2">
                <button type="button" className="min-h-11 rounded px-3 text-accent" onClick={() => void retry(op.opId)}>
                  Retry
                </button>
                <button type="button" className="min-h-11 rounded px-3 text-expense" onClick={() => void queue.discard(op.opId)}>
                  Discard
                </button>
              </div>
            </li>
          ))}
        </ul>
        <button type="button" autoFocus className="mt-3 min-h-11 w-full rounded" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
