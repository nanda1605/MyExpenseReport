import { txHash } from '../../domain/hash';
import { tx } from '../../test/data';
import { composeImport, type ImportRow } from './confirm';
import { MAX_NOTE, prepareImport, type PreviewRow } from './prepare';

const categories = [{ id: 'food', name: 'Food', type: 'expense' as const, icon: '', color: '', order: 0, archived: false }];
const rules = [{ id: 'r', pattern: 'booking', category: 'food', order: 0, isRegex: false }];
const statement = Array.from({ length: 120 }, (_, i) => ({ date: '2026-03-01', note: `booking ${i}`, signedCents: -100 - i }));
const existing = statement
  .filter((_, i) => i % 12 === 0)
  .map((r) => tx({ date: r.date, note: r.note, hash: txHash(r.date, -r.signedCents, r.note) }));
const preview = () => prepareImport(statement, existing, rules, { negativeIsExpense: true, categories });

// Skips what it holds already unless forced, as the server does.
function server(rows: ImportRow[]) {
  const held = new Set(existing.map((t) => t.hash));
  const added = rows.filter((r) => !r.skip && (r.force || !held.has(txHash(r.date, r.amountCents, r.note)))).length;
  return { added, skipped: rows.length - added };
}

const change = (rows: PreviewRow[], i: number, patch: Partial<PreviewRow>) => rows.map((r, at) => (at === i ? { ...r, ...patch } : r));

it('[US-2] sends all 120 rows, of which 110 are added and 10 skipped', () => {
  const { rows, leftOut } = composeImport(preview());
  expect(rows).toHaveLength(120);
  expect(leftOut).toBe(0);
  const result = server(rows);
  expect([result.added, result.skipped + leftOut]).toEqual([110, 10]);
});

it('does not send a row the user left out, and counts it as skipped', () => {
  const { rows, leftOut } = composeImport(change(preview(), 1, { excluded: true }));
  expect(rows).toHaveLength(119);
  expect(leftOut).toBe(1);
  expect(rows.some((r) => r.note === 'booking 1')).toBe(false);
});

it('forces a duplicate the user chose to import', () => {
  const { rows } = composeImport(change(preview(), 0, { excluded: false }));
  expect(rows.filter((r) => r.force)).toEqual([
    { date: '2026-03-01', note: 'booking 0', amountCents: 100, type: 'expense', category: 'food', force: true },
  ]);
  expect(server(rows)).toEqual({ added: 111, skipped: 9 });
});

it('keeps back a description the server would refuse', () => {
  const { rows, leftOut } = composeImport(change(preview(), 1, { note: 'x'.repeat(MAX_NOTE + 1) }));
  expect([rows.length, leftOut]).toEqual([119, 1]);
});

it('tells the server to skip an unchecked duplicate, whatever it holds by then', () => {
  const { rows } = composeImport(preview());
  expect(rows.filter((r) => r.skip).map((r) => r.note)).toEqual(existing.map((t) => t.note));
});
