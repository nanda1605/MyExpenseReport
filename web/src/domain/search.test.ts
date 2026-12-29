import { tx } from '../test/data';
import { searchTransactions } from './search';

const rows = [
  tx({ id: 'a', date: '2026-01-10', note: 'REWE Markt', amountCents: 1000, category: 'food' }),
  tx({ id: 'b', date: '2026-02-10', note: 'Rent February', amountCents: 80000, category: 'rent', createdBy: 'Partner2@Example.com ' }),
  tx({ id: 'c', date: '2026-03-10', note: 'rewe city', amountCents: 2500, category: 'food', createdBy: 'partner2@example.com' }),
  tx({ id: 'd', date: '2026-03-11', note: 'REWE deleted', deleted: true }),
];
const ids = (criteria: Parameters<typeof searchTransactions>[1]) => searchTransactions(rows, criteria).map((t) => t.id);

it('leaves out deleted entries', () => {
  expect(ids({})).toEqual(['a', 'b', 'c']);
});

it('finds text in the note, whatever the case or the spaces around it', () => {
  expect(ids({ text: ' rEwE ' })).toEqual(['a', 'c']);
  expect(ids({ text: '  ' })).toEqual(['a', 'b', 'c']);
});

it('includes both ends of a date range and of an amount range', () => {
  expect(ids({ dateFrom: '2026-02-10', dateTo: '2026-03-10' })).toEqual(['b', 'c']);
  expect(ids({ minCents: 1000, maxCents: 2500 })).toEqual(['a', 'c']);
  expect(ids({ maxCents: 0 })).toEqual([]);
});

it('filters by category and by who entered it', () => {
  expect(ids({ category: 'rent' })).toEqual(['b']);
  expect(ids({ member: 'partner2@example.com' })).toEqual(['b', 'c']);
});

it('needs every criterion to match', () => {
  expect(ids({ text: 'rewe', member: 'partner2@example.com', minCents: 2000 })).toEqual(['c']);
  expect(ids({ text: 'rewe', category: 'rent' })).toEqual([]);
});
