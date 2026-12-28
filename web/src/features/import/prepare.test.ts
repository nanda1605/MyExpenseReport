import { txHash } from '../../domain/hash';
import type { Transaction } from '../../domain/transaction';
import type { Category, Rule } from '../../domain/types';
import { prepareImport } from './prepare';
import type { RawRow } from './types';

const category = (id: string, type: Category['type']): Category => ({
  id,
  name: id,
  type,
  icon: '',
  color: '',
  order: 0,
  archived: false,
});
const categories = [category('groceries', 'expense'), category('shopping', 'expense'), category('refunds', 'income')];
const rule = (pattern: string, categoryId: string, order = 0): Rule => ({
  id: `${pattern}-${categoryId}`,
  pattern,
  category: categoryId,
  order,
  isRegex: false,
});
const opts = { negativeIsExpense: true, categories };

const raw = (note: string, signedCents: number, date = '2026-03-01'): RawRow => ({ date, note, signedCents });

// A transaction as the Sheet holds it: a positive amount and its hash.
const stored = (row: RawRow, over: Partial<Transaction> = {}): Transaction => ({
  id: `tx-${row.note}`,
  date: row.date,
  type: row.signedCents < 0 ? 'expense' : 'income',
  amountCents: Math.abs(row.signedCents),
  category: 'groceries',
  note: row.note,
  source: 'import',
  createdBy: 'a@example.com',
  createdByName: 'A',
  updatedBy: 'a@example.com',
  hash: txHash(row.date, Math.abs(row.signedCents), row.note),
  createdAt: '2026-03-02T00:00:00Z',
  updatedAt: '2026-03-02T00:00:00Z',
  deleted: false,
  ...over,
});

// 120 statement lines, of which every twelfth is already in the Sheet.
const statement = Array.from({ length: 120 }, (_, i) => raw(`booking ${i}`, -100 - i));
const already = statement.filter((_, i) => i % 12 === 0);

describe('prepareImport', () => {
  it('[US-2] marks the 10 of 120 rows that already exist and excludes them', () => {
    const rows = prepareImport(statement, already.map((r) => stored(r)), [], opts);
    expect(rows).toHaveLength(120);
    expect(rows.filter((r) => r.duplicate)).toHaveLength(10);
    expect(rows.filter((r) => !r.duplicate)).toHaveLength(110);
    expect(rows.every((r) => r.excluded === r.duplicate)).toBe(true);
    expect(new Set(rows.map((r) => r.key)).size).toBe(120);
  });

  // Undo soft-deletes the batch, so the same statement must import in full again.
  it('does not count a deleted transaction as existing', () => {
    const rows = prepareImport(statement, statement.map((r) => stored(r, { deleted: true })), [], opts);
    expect(rows.filter((r) => r.duplicate || r.excluded)).toEqual([]);
  });

  it('stores a positive amount and the hash of it', () => {
    const [row] = prepareImport([raw('Miete', -70000)], [], [], opts);
    expect(row).toMatchObject({ date: '2026-03-01', note: 'Miete', amountCents: 70000, type: 'expense' });
    expect(row.hash).toBe(txHash('2026-03-01', 70000, 'Miete'));
  });

  it('reads negative as expense and positive as income', () => {
    const rows = prepareImport([raw('out', -100), raw('in', 100)], [], [], opts);
    expect(rows.map((r) => r.type)).toEqual(['expense', 'income']);
  });

  // Some card statements list spending as positive.
  it('reads them the other way round when negativeIsExpense is false', () => {
    const rows = prepareImport([raw('a', -100), raw('b', 100)], [], [], { ...opts, negativeIsExpense: false });
    expect(rows.map((r) => r.type)).toEqual(['income', 'expense']);
  });

  it('takes the category from the rules and leaves unmatched rows null', () => {
    const rows = prepareImport([raw('LIDL Berlin', -100), raw('Kiosk', -100)], [], [rule('lidl', 'groceries')], opts);
    expect(rows.map((r) => r.category)).toEqual(['groceries', null]);
  });

  // The server refuses an expense filed under an income category, and with it the whole import.
  it('only applies rules whose category fits the row', () => {
    const rules = [rule('amazon', 'shopping', 0), rule('amazon', 'refunds', 1), rule('lidl', 'groceries')];
    const rows = prepareImport(
      [raw('Amazon order', -100), raw('Amazon refund', 100), raw('Lidl Pfand', 25)],
      [],
      rules,
      opts,
    );
    expect(rows.map((r) => r.category)).toEqual(['shopping', 'refunds', null]);
  });

  it('ignores a rule for a category that does not exist', () => {
    const rows = prepareImport([raw('Kiosk', -100)], [], [rule('kiosk', 'gone')], opts);
    expect(rows[0].category).toBeNull();
  });

  // Two identical coffees can both be real, so a repeat is pointed out and still sent.
  it('keeps both of two identical rows in a file and marks the second as a possible repeat', () => {
    const rows = prepareImport([raw('Coffee', -350), raw('  coffee ', -350)], [], [], opts);
    expect(rows.map(({ duplicate, possibleRepeat, excluded }) => ({ duplicate, possibleRepeat, excluded }))).toEqual([
      { duplicate: false, possibleRepeat: false, excluded: false },
      { duplicate: false, possibleRepeat: true, excluded: false },
    ]);
    expect(rows[0].key).not.toBe(rows[1].key);
  });

  // The server compares against what was there before the import.
  it('marks every copy of an existing row as a duplicate', () => {
    const coffee = raw('Coffee', -350);
    const rows = prepareImport([coffee, coffee], [stored(coffee)], [], opts);
    expect(rows.map((r) => r.duplicate)).toEqual([true, true]);
  });
});
