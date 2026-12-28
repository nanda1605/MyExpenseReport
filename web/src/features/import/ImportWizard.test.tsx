import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import { txHash } from '../../domain/hash';
import type { Category, Rule, Settings } from '../../domain/types';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

const category = (id: string, name: string, type: Category['type'] = 'expense', archived = false): Category => ({
  id,
  name,
  type,
  icon: '🛒',
  color: '#111111',
  order: 0,
  archived,
});
const CATEGORIES = [
  category('food', 'Food'),
  category('rent', 'Rent'),
  category('old', 'Old', 'expense', true),
  category('salary', 'Salary', 'income'),
];
const RULES: Rule[] = [{ id: 'rule-0001', pattern: 'lidl', category: 'food', order: 0, isRegex: false }];
const SETTINGS: Settings = { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0 };

const CSV = ['Buchungstag;Verwendungszweck;Betrag', '05.03.2026;LIDL Berlin;-12,50', '06.03.2026;Miete;-800,00', '07.03.2026;Gehalt;2000,00'].join('\n');

function open(existing = [tx({ date: '2026-03-06', note: 'Miete', hash: txHash('2026-03-06', 80000, 'Miete') })], settings = SETTINGS) {
  const state = { settings: { ...settings } };
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listRules') return RULES;
    if (action === 'getSettings') return { ...state.settings };
    if (action === 'saveSettings') return Object.assign(state.settings, payload);
    if (action === 'saveImportProfile') {
      const { bank, profile } = payload as { bank: string; profile: unknown };
      const stored = JSON.parse(state.settings.importProfiles ?? '{}');
      return Object.assign(state.settings, { importProfiles: JSON.stringify({ ...stored, [bank]: profile }) });
    }
    if (action === 'listTransactions') {
      const { from, to } = payload as { from: string; to: string };
      return existing.filter((t) => t.date >= from && t.date <= to);
    }
    return [];
  });
  renderData(
    <MemoryRouter initialEntries={['/other/import']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return { ...fakes, state };
}

async function upload(content: string | Uint8Array<ArrayBuffer> = CSV) {
  const input = await screen.findByLabelText('Bank statement (CSV or PDF)');
  await waitFor(() => expect(input).toBeEnabled());
  await userEvent.upload(input, new File([content], 'march.csv', { type: 'text/csv' }));
}

const select = (name: string) => screen.getByRole('combobox', { name });
const next = () => userEvent.click(screen.getByRole('button', { name: 'Continue' }));
const items = () => within(screen.getByRole('list', { name: 'Rows to import' })).getAllByRole('listitem');
const count = () => screen.getByTestId('import-count');
const include = (i: number) => within(items()[i]).getByRole('checkbox', { name: 'Import this row' });

const tab = (name: string) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^${name} \\(`) }));

async function preview(...args: Parameters<typeof open>) {
  const view = open(...args);
  await upload();
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  await waitFor(() => expect(count()).toHaveTextContent('2 of 3 rows'));
  return view;
}

it('pre-fills the mapping from the file', async () => {
  open();
  await upload();
  expect(select('Date column')).toHaveDisplayValue('Buchungstag');
  expect(select('Description column')).toHaveDisplayValue('Verwendungszweck');
  expect(select('Amount column')).toHaveDisplayValue('Betrag');
  expect(select('Date format')).toHaveValue('dd.MM.yyyy');
  expect(select('Decimal separator')).toHaveValue(',');
  expect(screen.getByRole('checkbox', { name: 'Negative amounts are expenses' })).toBeChecked();
  expect(screen.getByText('Importing as')).toHaveTextContent('Partner 1');
});

it('reads a Windows-1252 file', async () => {
  open();
  const text = 'Buchungstag;Verwendungszweck;Betrag\n05.03.2026;Bäcker;-2,00';
  await upload(Uint8Array.from(text, (c) => c.charCodeAt(0)));
  await next();
  expect(await screen.findByDisplayValue('Bäcker')).toBeInTheDocument();
});

it('will not continue until every needed column is chosen', async () => {
  open();
  await upload();
  await userEvent.selectOptions(select('Description column'), '');
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
});

it('lists unreadable rows, which have to be acknowledged', async () => {
  open();
  await upload(`${CSV}\n31.02.2026;Broken;-1,00`);
  expect(screen.getByText(/Row 4: "31.02.2026" is not a dd.MM.yyyy date/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Continue without these rows' }));
  await next();
  await waitFor(() => expect(count()).toHaveTextContent('of 3 rows'));
});

it('says why a broken file cannot be read', async () => {
  open();
  await upload('a;b\n"never closed;1');
  expect(screen.getByRole('alert')).toHaveTextContent('quote');
});

it('marks duplicates, leaves them out, and applies the rules', async () => {
  await preview();
  expect(screen.getByText('1 row needs a category.')).toBeInTheDocument();
  await tab('Ignored');
  expect(items()[0]).toHaveTextContent('Already entered');
  expect(include(0)).not.toBeChecked();
  await tab('Categorised');
  expect(within(items()[0]).getByRole('combobox', { name: 'Category' })).toHaveValue('food');
});

it('takes an excluded row out of the count', async () => {
  await preview();
  await userEvent.click(include(0));
  expect(count()).toHaveTextContent('1 of 3 rows');
});

it('assigns a category to the selected rows of its type', async () => {
  open([]);
  await upload('Buchungstag;Verwendungszweck;Betrag\n05.03.2026;Kiosk;-3,00\n06.03.2026;Bar;-4,00\n07.03.2026;Gehalt;2000,00');
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
  await userEvent.selectOptions(select('Category for selected rows'), 'Rent');
  await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
  // The salary is income, so it is still to be done.
  expect(items()).toHaveLength(1);
  expect(items()[0]).toHaveTextContent('Income');
  await tab('Categorised');
  const chosen = items().map((item) => (within(item).getByRole('combobox', { name: 'Category' }) as HTMLSelectElement).value);
  expect(chosen).toEqual(['rent', 'rent']);
});

it('checks an edited row for duplicates again', async () => {
  await preview();
  await tab('Ignored');
  const note = within(items()[0]).getByRole('textbox', { name: 'Description' });
  await userEvent.clear(note);
  await userEvent.type(note, 'Miete April');
  await userEvent.tab();
  expect(count()).toHaveTextContent('3 of 3 rows');
  await tab('Yet to categorise');
  expect(items()[0]).not.toHaveTextContent('Already entered');
  expect(within(items()[0]).getByRole('textbox', { name: 'Description' })).toHaveValue('Miete April');
  expect(include(0)).toBeChecked();
});

it('refuses an amount or date that cannot be read', async () => {
  await preview();
  await tab('Categorised');
  const amount = within(items()[0]).getByRole('textbox', { name: 'Amount (€)' });
  await userEvent.clear(amount);
  await userEvent.type(amount, 'abc');
  await userEvent.tab();
  expect(amount).toHaveValue('12,50');
  expect(items()[0]).toHaveTextContent('Enter an amount above 0');
});

it('re-reads income and expense when the sign is switched, keeping edits', async () => {
  await preview();
  await tab('Categorised');
  await userEvent.click(include(0));
  await userEvent.click(screen.getByRole('button', { name: 'Back to columns' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Negative amounts are expenses' }));
  await next();
  expect(items()[0]).toHaveTextContent('Expense'); // the salary
  await tab('Ignored');
  expect(items()[0]).toHaveTextContent('Income'); // Lidl, still left out
  expect(include(0)).not.toBeChecked();
});

it('remembers the mapping for the next file of this bank', async () => {
  const { state, call } = open();
  await upload();
  await userEvent.selectOptions(select('Description column'), 'Buchungstag');
  await next();
  await waitFor(() => expect(state.settings.importProfiles).toBeDefined());
  await userEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
  await upload();
  expect(select('Description column')).toHaveDisplayValue('Buchungstag');
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(call.mock.calls.filter(([action]) => action === 'saveImportProfile')).toHaveLength(2);
});

it('saves nothing when not asked to', async () => {
  const { call } = open();
  await upload();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Remember for this bank' }));
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(call.mock.calls.filter(([action]) => action === 'saveImportProfile')).toHaveLength(0);
});

it.each([
  ['debit and credit columns', 'Buchungstag;Verwendungszweck;Soll;Haben\n05.03.2026;Kauf;12,50;'],
  ['an S/H marker', 'Buchungstag;Verwendungszweck;Betrag;Soll/Haben\n05.03.2026;Kauf;12,50;S'],
])('takes the direction from %s, whatever the sign setting', async (_, csv) => {
  const bank = JSON.stringify(csv.split('\n')[0].split(';'));
  const split = csv.includes(';Haben');
  const mapping = { date: 0, note: 1, dateFormat: 'dd.MM.yyyy', decimal: ',', ...(split ? { debit: 2, credit: 3 } : { amount: 2, sign: 3 }) };
  // A saved profile could still carry the switched-off setting.
  open([], { ...SETTINGS, importProfiles: JSON.stringify({ [bank]: { mapping, negativeIsExpense: false } }) });
  await upload(csv);
  expect(screen.queryByRole('checkbox', { name: 'Negative amounts are expenses' })).not.toBeInTheDocument();
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(items()[0]).toHaveTextContent('Expense');
});

it('does not count a row whose description is too long until it is shortened', async () => {
  open([]);
  await upload(`Buchungstag;Verwendungszweck;Betrag\n05.03.2026;${'x'.repeat(1001)};-1,00\n06.03.2026;ok;-2,00`);
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(count()).toHaveTextContent('1 of 2 rows');
  expect(items()[0]).toHaveTextContent('over 1.000 characters');
  expect(include(0)).not.toBeChecked();
  expect(include(0)).toBeDisabled();
  const note = within(items()[0]).getByRole('textbox', { name: 'Description' });
  await userEvent.clear(note);
  await userEvent.type(note, 'short');
  await userEvent.tab();
  expect(count()).toHaveTextContent('2 of 2 rows');
  expect(include(0)).toBeChecked();
  expect(include(0)).toBeEnabled();
  expect(items()[0]).not.toHaveTextContent('over 1.000 characters');
});

it('sends a second save only after the first is answered, so the latest mapping wins', async () => {
  const { call } = open([]);
  const answer: ((fail: boolean) => void)[] = [];
  const usual = call.getMockImplementation()!;
  call.mockImplementation((action, payload) =>
    action === 'saveImportProfile'
      ? new Promise((resolve, reject) => answer.push((fail) => (fail ? reject(new Error('lost')) : resolve({}))))
      : usual(action, payload),
  );
  const saves = () => call.mock.calls.filter(([action]) => action === 'saveImportProfile');
  await upload();
  await next();
  await userEvent.click(screen.getByRole('button', { name: 'Back to columns' }));
  await userEvent.selectOptions(select('Description column'), 'Buchungstag');
  await next();
  expect(saves()).toHaveLength(1);
  answer[0](true);
  await waitFor(() => expect(saves()).toHaveLength(2));
  expect(saves()[1][1]).toMatchObject({ profile: { mapping: { note: 0 } } });
  answer[1](false);
  // The older failure says nothing about the mapping that was saved after it.
  await waitFor(() => expect(screen.queryByText(/were not remembered/)).not.toBeInTheDocument());
});

it('keeps a row left out when its long description is shortened', async () => {
  open([]);
  await upload();
  await next();
  await screen.findByRole('list', { name: 'Rows to import' });
  await tab('Categorised');
  await userEvent.click(include(0));
  await tab('Ignored');
  const note = within(items()[0]).getByRole('textbox', { name: 'Description' });
  // Past the field's own limit, as a file can be.
  fireEvent.change(note, { target: { value: 'x'.repeat(1001) } });
  fireEvent.blur(note);
  expect(include(0)).toBeDisabled();
  fireEvent.change(note, { target: { value: 'short' } });
  fireEvent.blur(note);
  expect(include(0)).toBeEnabled();
  expect(include(0)).not.toBeChecked();
});
