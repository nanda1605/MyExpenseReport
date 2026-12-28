import { tx } from '../../test/data';
import { suggestFromNotes } from './useNoteSuggestions';

const row = (note: string, date: string, change: Parameters<typeof tx>[0] = {}) => tx({ id: `${note}-${date}`, note, date, ...change });
const notes = (...args: Parameters<typeof suggestFromNotes>) => suggestFromNotes(...args).map((s) => s.note);

it('matches the start of a note, whatever the case', () => {
  const history = [row('Lidl Berlin', '2026-03-01'), row('Aldi', '2026-03-02'), row('at Lidl', '2026-03-03')];
  expect(notes(history, 'lI', 'expense')).toEqual(['Lidl Berlin']);
  expect(notes(history, '  lidl ', 'expense')).toEqual(['Lidl Berlin']);
});

it('puts the most recent first, by date and then by time of entry', () => {
  const history = [
    row('Shop A', '2026-03-01'),
    row('Shop B', '2026-03-09', { createdAt: '2026-03-09T08:00:00.000Z' }),
    row('Shop C', '2026-03-09', { createdAt: '2026-03-09T09:00:00.000Z' }),
    row('Shop D', '2026-03-05'),
  ];
  expect(notes(history, 'shop', 'expense')).toEqual(['Shop C', 'Shop B', 'Shop D', 'Shop A']);
});

it('offers each note once, with the category and amount last used', () => {
  const history = [
    row('lidl', '2026-03-01', { category: 'food', amountCents: 100 }),
    row('Lidl', '2026-03-08', { category: 'groceries', amountCents: 2350 }),
    row('LIDL ', '2026-03-04', { category: 'food', amountCents: 999 }),
  ];
  expect(suggestFromNotes(history, 'li', 'expense')).toEqual([{ note: 'Lidl', category: 'groceries', amountCents: 2350 }]);
});

it('offers at most five', () => {
  const history = [1, 2, 3, 4, 5, 6, 7].map((day) => row(`Shop ${day}`, `2026-03-0${day}`));
  expect(notes(history, 'shop', 'expense')).toEqual(['Shop 7', 'Shop 6', 'Shop 5', 'Shop 4', 'Shop 3']);
});

it('only offers the given type', () => {
  const history = [row('Refund Lidl', '2026-03-01', { type: 'income' }), row('Rent', '2026-03-02')];
  expect(notes(history, 'r', 'income')).toEqual(['Refund Lidl']);
  expect(notes(history, 'r', 'expense')).toEqual(['Rent']);
});

it('leaves out deleted entries, and offers nothing for an empty note', () => {
  const history = [row('Lidl', '2026-03-01', { deleted: true }), row('Aldi', '2026-03-01'), row('', '2026-03-02')];
  expect(notes(history, 'l', 'expense')).toEqual([]);
  expect(notes(history, ' ', 'expense')).toEqual([]);
});
