import { useState } from 'react';
import { useQueuedOps } from '../data/useData';
import { DeadLetterList } from './DeadLetterList';

export function SyncBadge() {
  const ops = useQueuedOps();
  const [open, setOpen] = useState(false);
  const pending = ops.filter((op) => op.status === 'pending').length;
  const failed = ops.length - pending;

  return (
    <>
      {ops.length > 0 && (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded px-3 text-sm">
          {pending > 0 && <span className="text-muted">{pending} pending sync</span>}
          {failed > 0 && <span className="ml-2 font-medium text-expense">⚠ {failed} failed</span>}
        </button>
      )}
      {open && <DeadLetterList onClose={() => setOpen(false)} />}
    </>
  );
}
