// The Export button of a report (task 5.4): as CSV, or as a picture or PDF with the chart.
import { type RefObject, useState } from 'react';
import type { Category } from '../../domain/types';
import { reportToCsv } from '../settings/exportCsv';
import { exportReport } from '../settings/exportReport';
import { saveFile } from '../settings/saveFile';
import type { NamedShare } from './CategoryList';

interface Props {
  name: string; // of the file, without its ending
  title: string; // on the picture
  shares: NamedShare[];
  categories: Category[] | undefined;
  chart: RefObject<HTMLElement | null>; // holds the donut
}

const BUTTON = 'min-h-11 flex-1 rounded-lg bg-surface px-3 font-medium text-accent disabled:opacity-50';

export function ExportReport({ name, title, shares, categories, chart }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A picture or PDF waiting to be saved. A phone shares a file only right after a tap, and making
  // one can take longer than that, so saving is a tap of its own.
  const [ready, setReady] = useState<{ blob: Blob; format: string; of: string } | null>(null);
  // What the file shows. One made before this changed is not offered.
  const of = JSON.stringify([name, title, shares]);

  const make = async (format: 'csv' | 'png' | 'pdf') => {
    if (format === 'csv') {
      return new Blob([reportToCsv(shares, categories ?? [])], { type: 'text/csv;charset=utf-8' });
    }
    const svg = chart.current?.querySelector('svg');
    if (!svg) throw new Error('the chart is not on screen');
    return exportReport({ title, svg, lines: shares.filter((s) => s.totalCents > 0).map((s) => ({ ...s, cents: s.totalCents })) }, format);
  };

  const send = async (blob: Blob, format: string) => {
    setError(null);
    try {
      await saveFile(blob, `${name}.${format}`);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  const choose = async (format: 'csv' | 'png' | 'pdf') => {
    setBusy(true);
    setError(null);
    setReady(null);
    try {
      const blob = await make(format);
      // A CSV is made at once, so it can go out on this tap.
      if (format === 'csv') await send(blob, format);
      else setReady({ blob, format, of });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={BUTTON}>
        Export
      </button>
      {open && (
        <div role="group" aria-label="Export as" className="flex gap-2">
          {(['csv', 'png', 'pdf'] as const).map((format) => (
            <button key={format} type="button" disabled={busy} onClick={() => void choose(format)} className={BUTTON}>
              {format.toUpperCase()}
            </button>
          ))}
        </div>
      )}
      {open && ready?.of === of && (
        <button type="button" onClick={() => void send(ready.blob, ready.format)} className={BUTTON}>
          Save {ready.format.toUpperCase()}
        </button>
      )}
      {error && (
        <p role="alert" className="text-expense">
          Could not export: {error}
        </p>
      )}
    </div>
  );
}
