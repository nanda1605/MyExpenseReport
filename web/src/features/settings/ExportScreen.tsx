// All entries as a CSV file (task 5.4). Loading them all takes a while, so it is asked for first, and
// saving is a second tap: a phone shares a file only right after one.
import { useState } from 'react';
import { useData } from '../../data/useData';
import { useCategories } from '../../data/useReferenceData';
import { useRangeTransactions } from '../../data/useTransactions';
import { todayLocal } from '../../lib/dates';
import { useOnline } from '../../lib/useOnline';
import { toCsv } from './exportCsv';
import { saveFile } from './saveFile';

const BUTTON = 'min-h-12 rounded-lg bg-accent px-4 font-medium text-surface disabled:opacity-50';

export function ExportScreen() {
  const { ready } = useData();
  const online = useOnline();
  const [asked, setAsked] = useState(false);
  const categories = useCategories();
  const transactions = useRangeTransactions('0000-01-01', '9999-12-31', asked);

  const error = asked ? (transactions.error ?? categories.error) : null;
  // Not what is left from an earlier look while newer entries are on their way.
  const whole = asked && !error && transactions.complete && !transactions.isFetching && categories.data;
  const count = whole ? transactions.data!.filter((t) => !t.deleted).length : 0;

  const save = () => {
    const csv = toCsv(transactions.data!, categories.data!);
    void saveFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `expenses-${todayLocal()}.csv`);
  };

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Export</h1>
      <p className="text-muted">
        All entries of the family as a CSV file, for a spreadsheet. Importing it again does not bring back categories or who
        entered them.
      </p>
      {!(ready && online) && <p className="text-muted">Exporting needs a connection.</p>}
      {!asked && (
        <button type="button" disabled={!(ready && online)} onClick={() => setAsked(true)} className={BUTTON}>
          Export all entries
        </button>
      )}
      {error && (
        <>
          <p role="alert" className="text-expense">
            {error.message}
          </p>
          <button type="button" onClick={() => void Promise.all([transactions.refetch(), categories.refetch()])} className={BUTTON}>
            Try again
          </button>
        </>
      )}
      {asked && !error && !whole && (
        <p role="status" className="text-muted">
          Loading all entries…
        </p>
      )}
      {whole && (
        <button type="button" onClick={save} className={BUTTON}>
          Save CSV ({count} {count === 1 ? 'entry' : 'entries'})
        </button>
      )}
    </div>
  );
}
