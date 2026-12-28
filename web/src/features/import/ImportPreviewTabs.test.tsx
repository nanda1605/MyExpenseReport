import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import { txHash } from '../../domain/hash';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';
import { BANKS } from './pdf/banks';
import type { RawRow } from './types';

vi.mock('./pdf/extract', () => ({ extractPdfText: vi.fn().mockResolvedValue('statement') }));
vi.mock('./pdf/banks', () => ({ BANKS: [] }));

const CATEGORIES = [{ id: 'food', name: 'Food', type: 'expense', icon: '🛒', color: '#111111', order: 0, archived: false }];
const RULES = [{ id: 'rule-0001', pattern: 'lidl', category: 'food', order: 0, isRegex: false }];
const ROWS: RawRow[] = [
  { date: '2026-03-05', note: 'LIDL Berlin', signedCents: -1250 },
  { date: '2026-03-06', note: 'Miete', signedCents: -80000 }, // already entered
  { date: '2026-03-07', note: 'Kiosk', signedCents: -300 },
  { date: '2026-03-08', note: 'Umbuchung', signedCents: -10000, ignored: 'Move between own accounts' },
];

async function preview(rows = ROWS) {
  BANKS.splice(0, BANKS.length, { id: 'test', name: 'Test', matches: () => true, parse: () => rows });
  const sent: { rows: { note: string }[] }[] = [];
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listRules') return RULES;
    if (action === 'getSettings') return {};
    if (action === 'listTransactions') return [tx({ date: '2026-03-06', note: 'Miete', hash: txHash('2026-03-06', 80000, 'Miete') })];
    if (action === 'importStatement') {
      sent.push(payload);
      return { batchId: 'b', added: 2, skipped: 1 };
    }
    return [];
  });
  renderData(
    <MemoryRouter initialEntries={['/other/import']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  const input = await screen.findByLabelText('Bank statement (CSV or PDF)');
  await userEvent.upload(input, new File(['%PDF'], 'march.pdf', { type: 'application/pdf' }));
  await screen.findByRole('list', { name: 'Rows to import' });
  await waitFor(() => expect(screen.queryByText(/Checking for duplicates/)).not.toBeInTheDocument());
  return { sent };
}

const tab = (name: RegExp) => screen.getByRole('button', { name });
const open = (name: RegExp) => userEvent.click(tab(name));
const items = () => within(screen.getByRole('list', { name: 'Rows to import' })).queryAllByRole('listitem');
const notes = () => items().map((item) => (within(item).getByRole('textbox', { name: 'Description' }) as HTMLInputElement).value);

const DONE = /^Categorised \(/;
const TODO = /^Yet to categorise \(/;
const IGNORED = /^Ignored \(/;

it('splits the rows into three tabs, starting with those still to be done', async () => {
  await preview();
  expect(tab(DONE)).toHaveTextContent('(1)');
  expect(tab(TODO)).toHaveTextContent('(1)');
  expect(tab(IGNORED)).toHaveTextContent('(2)');
  expect(tab(TODO)).toHaveAttribute('aria-pressed', 'true');
  expect(notes()).toEqual(['Kiosk']);
  await open(DONE);
  expect(notes()).toEqual(['LIDL Berlin']);
  await open(IGNORED);
  expect(notes()).toEqual(['Miete', 'Umbuchung']);
  expect(items()[0]).toHaveTextContent('Already entered');
  expect(items()[1]).toHaveTextContent('Left out: Move between own accounts');
});

it('starts with the categorised rows when there is nothing left to do', async () => {
  await preview([ROWS[0]]);
  expect(tab(DONE)).toHaveAttribute('aria-pressed', 'true');
});

// Until the Sheet is read, a row already entered looks like one still to be categorised.
it('does not start on an empty tab when the only unfinished row turns out to be entered', async () => {
  await preview([ROWS[0], ROWS[1]]);
  expect(tab(DONE)).toHaveAttribute('aria-pressed', 'true');
  expect(notes()).toEqual(['LIDL Berlin']);
});

it('moves a row on once it has a category, and stays on the tab', async () => {
  await preview();
  await userEvent.selectOptions(within(items()[0]).getByRole('combobox', { name: 'Category' }), 'Food');
  expect(items()).toHaveLength(0);
  expect(screen.getByText('Nothing here.')).toBeInTheDocument();
  expect(tab(TODO)).toHaveAttribute('aria-pressed', 'true');
  expect(tab(DONE)).toHaveTextContent('(2)');
});

it('takes back a row the bank profile left out, and keeps it through an edit', async () => {
  const { sent } = await preview();
  await open(IGNORED);
  await userEvent.click(within(items()[1]).getByRole('checkbox', { name: 'Import this row' }));
  await open(TODO);
  const note = within(items()[1]).getByRole('textbox', { name: 'Description' });
  await userEvent.type(note, ' Sparen');
  await userEvent.tab();
  expect(notes()).toEqual(['Kiosk', 'Umbuchung Sparen']);
  for (const item of items()) await userEvent.selectOptions(within(item).getByRole('combobox', { name: 'Category' }), 'Food');
  await userEvent.click(screen.getByRole('button', { name: 'Import 3 rows' }));
  await screen.findByText(/added/);
  expect(sent[0].rows.map((r) => r.note)).toEqual(['LIDL Berlin', 'Miete', 'Kiosk', 'Umbuchung Sparen']);
});

it('does not send a row the bank profile left out', async () => {
  const { sent } = await preview([ROWS[0], ROWS[3]]);
  await userEvent.click(screen.getByRole('button', { name: 'Import 1 row' }));
  await screen.findByText(/added/);
  expect(sent[0].rows.map((r) => r.note)).toEqual(['LIDL Berlin']);
});

// A hidden row must not be given a category by a button that does not show it.
it('selects and assigns only on the tab in view', async () => {
  await preview();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
  await open(IGNORED);
  expect(screen.getByRole('checkbox', { name: 'Select all shown' })).not.toBeChecked();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Category for selected rows' }), 'Food');
  expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
});

// Taking a row back is not the same as saying "import it although it is already entered".
it('leaves out a taken-back row that an edit turns into a duplicate', async () => {
  const { sent } = await preview([ROWS[0], { date: '2026-03-06', note: 'Miete Dauerauftrag', signedCents: -80000, ignored: 'Move between own accounts' }]);
  await open(IGNORED);
  await userEvent.click(within(items()[0]).getByRole('checkbox', { name: 'Import this row' }));
  await open(TODO);
  const note = within(items()[0]).getByRole('textbox', { name: 'Description' });
  await userEvent.clear(note);
  await userEvent.type(note, 'Miete');
  await userEvent.tab();
  expect(items()[0]).toHaveTextContent('Already entered');
  expect(within(items()[0]).getByRole('checkbox', { name: 'Import this row' })).not.toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Import 1 row' }));
  await screen.findByText(/added/);
  expect(sent[0].rows[1]).toMatchObject({ note: 'Miete', force: false, skip: true });
});

// Leaving the field applies the edit. A row that jumped tabs then would take the click's target with it.
it('keeps an edited row in place, so that the click that left the field still lands', async () => {
  await preview([{ date: '2026-03-05', note: 'LIDL '.padEnd(1001, 'x'), signedCents: -1250 }]);
  const note = within(items()[0]).getByRole('textbox', { name: 'Description' });
  await userEvent.click(note);
  fireEvent.change(note, { target: { value: 'LIDL' } });
  await userEvent.click(within(items()[0]).getByRole('checkbox', { name: 'Import this row' }));
  expect(screen.getByTestId('import-count')).toHaveTextContent('0 of 1 rows');
  // The click was a choice about the row, so it now goes where it belongs.
  expect(items()).toHaveLength(0);
  expect(tab(IGNORED)).toHaveTextContent('(1)');
});

it('moves an edited row on when the tabs are next used', async () => {
  await preview([{ date: '2026-03-05', note: 'LIDL '.padEnd(1001, 'x'), signedCents: -1250 }]);
  const note = within(items()[0]).getByRole('textbox', { name: 'Description' });
  fireEvent.change(note, { target: { value: 'LIDL' } });
  fireEvent.blur(note);
  expect(notes()).toEqual(['LIDL']);
  await open(DONE);
  expect(notes()).toEqual(['LIDL']);
  expect(tab(TODO)).toHaveTextContent('(0)');
});

it('lists the categories to choose from alphabetically', async () => {
  const before = CATEGORIES.splice(0, CATEGORIES.length,
    { id: 'zoo', name: 'Zoo', type: 'expense', icon: '', color: '#111111', order: 0, archived: false },
    { id: 'food', name: 'Food', type: 'expense', icon: '', color: '#111111', order: 1, archived: false },
    { id: 'baecker', name: 'Bäcker', type: 'expense', icon: '', color: '#111111', order: 2, archived: false },
  );
  try {
    await preview();
    const names = (box: HTMLElement) => within(box).getAllByRole('option').map((o) => o.textContent).slice(1);
    expect(names(within(items()[0]).getByRole('combobox', { name: 'Category' }))).toEqual(['Bäcker', 'Food', 'Zoo']);
    expect(names(screen.getByRole('combobox', { name: 'Category for selected rows' }))).toEqual(['Bäcker', 'Food', 'Zoo']);
  } finally {
    CATEGORIES.splice(0, CATEGORIES.length, ...before);
  }
});
