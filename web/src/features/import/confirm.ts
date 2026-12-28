// What of the preview is sent to the server (task 4.6). Pure.
import { MAX_NOTE, type PreviewRow } from './prepare';

export interface ImportRow {
  date: string;
  note: string;
  amountCents: number;
  type: PreviewRow['type'];
  category: string | null;
  force: boolean; // add it although the Sheet has it
  skip?: true; // count it as skipped, and never add it
}

// The server refuses a whole batch for one such row.
const fits = (row: PreviewRow) => row.note.length <= MAX_NOTE;

// Every duplicate is sent, so that the server counts and records what is skipped. One the user left
// unchecked says so: its match may be gone by then. `leftOut` counts the rows not sent.
export function composeImport(preview: PreviewRow[]): { rows: ImportRow[]; leftOut: number } {
  const rows = preview
    .filter((row) => fits(row) && (row.duplicate || !row.excluded))
    .map(({ date, note, amountCents, type, category, duplicate, excluded }) => ({
      date,
      note,
      amountCents,
      type,
      category,
      force: duplicate && !excluded,
      ...(duplicate && excluded ? { skip: true as const } : {}),
    }));
  return { rows, leftOut: preview.length - rows.length };
}

// The rows the user means to add.
export const chosenRows = (preview: PreviewRow[]) => preview.filter((row) => fits(row) && !row.excluded);

export type Group = 'done' | 'todo' | 'ignored';

// The tab of the preview a row is on. To do: a choice, a category or a shorter description.
export function groupOf(row: PreviewRow): Group {
  if (row.undecided) return 'todo';
  if (row.excluded) return 'ignored';
  return row.category === null || !fits(row) ? 'todo' : 'done';
}
