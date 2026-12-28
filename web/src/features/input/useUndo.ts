import { useEffect, useState } from 'react';
import { useDeleteTransaction } from '../../data/useTransactions';
import type { ToastProps } from '../../ui/Toast';

export const UNDO_MS = 5000;

interface Notice {
  message: string;
  id?: string; // the entry that can still be undone
  removed?: string; // the entry being deleted
}

// The toast after an entry is added. Offer it as soon as the entry is submitted, with an id the
// caller made: waiting for the server would delay it by seconds.
export function useUndo() {
  const { mutateAsync } = useDeleteTransaction();
  const [notice, setNotice] = useState<Notice | null>(null);
  // Kept apart from the toast, which may belong to a newer entry by the time a delete fails.
  const [error, setError] = useState<string | null>(null);

  // Every new notice gets the full time.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const undo = (id: string, added: string) => {
    setNotice({ message: 'Entry removed', removed: id });
    mutateAsync({ id }).catch((failure: Error) => {
      setNotice((current) => (current?.removed === id ? null : current));
      setError(`Could not undo "${added}": ${failure.message}`);
    });
  };

  const id = notice?.id;
  const toast: ToastProps = {
    message: notice?.message,
    action: id ? { label: 'Undo', onClick: () => undo(id, notice.message) } : undefined,
  };

  return {
    toast,
    error,
    offer: (entryId: string, message: string) => {
      setError(null);
      setNotice({ id: entryId, message });
    },
    // For an entry the server refused: there is nothing to undo.
    retract: (entryId: string) => setNotice((current) => (current?.id === entryId ? null : current)),
  };
}
