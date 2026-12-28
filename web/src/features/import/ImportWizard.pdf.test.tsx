import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import type { Category, Rule } from '../../domain/types';
import { dataFakes, renderData } from '../../test/renderData';
import { BANKS } from './pdf/banks';
import { extractPdfText } from './pdf/extract';
import { type BankProfile, ImportError } from './pdf/profile';

// Reading a real PDF is tested with pdf/extract. No bank is known yet (task 4.9), so a made-up one.
vi.mock('./pdf/extract', () => ({ extractPdfText: vi.fn() }));
vi.mock('./pdf/banks', () => ({ BANKS: [] }));

const CATEGORIES: Category[] = [{ id: 'food', name: 'Food', type: 'expense', icon: '🛒', color: '#111111', order: 0, archived: false }];
const RULES: Rule[] = [{ id: 'rule-0001', pattern: 'lidl', category: 'food', order: 0, isRegex: false }];

const bank: BankProfile = {
  id: 'test-bank',
  name: 'Test Bank',
  matches: (text) => text.startsWith('Test Bank'),
  parse: () => [
    { date: '2026-03-05', note: 'LIDL Berlin', signedCents: -1250 },
    { date: '2026-03-07', note: 'Gehalt', signedCents: 200000 },
  ],
};

beforeEach(() => {
  BANKS.splice(0, BANKS.length, bank);
  vi.mocked(extractPdfText).mockReset().mockResolvedValue('Test Bank\nstatement');
});

function open() {
  const fakes = dataFakes((action) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listRules') return RULES;
    if (action === 'getSettings') return { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0 };
    return [];
  });
  renderData(
    <MemoryRouter initialEntries={['/other/import']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return fakes;
}

const picker = () => screen.findByLabelText('Bank statement (CSV or PDF)');

async function upload(name = 'march.pdf', type = 'application/pdf', content = '%PDF-1.4') {
  const input = await picker();
  await waitFor(() => expect(input).toBeEnabled());
  await userEvent.upload(input, new File([content], name, { type }));
}

const items = () => within(screen.getByRole('list', { name: 'Rows to import' })).getAllByRole('listitem');

const tab = (name: string) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^${name} \\(`) }));

it('offers PDF as well as CSV', async () => {
  open();
  expect(await picker()).toHaveAttribute('accept', expect.stringContaining('.pdf'));
});

it('takes a statement of a known bank straight to the preview, with the rules applied', async () => {
  const { call } = open();
  await upload();
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(items()[0]).toHaveTextContent('Income'); // the salary, still without a category
  await tab('Categorised');
  expect(items()[0]).toHaveTextContent('Expense');
  expect(within(items()[0]).getByRole('combobox', { name: 'Category' })).toHaveValue('food');
  // A PDF has no columns to choose or to remember.
  expect(screen.queryByRole('button', { name: 'Back to columns' })).not.toBeInTheDocument();
  expect(call.mock.calls.filter(([action]) => action === 'saveImportProfile')).toHaveLength(0);
});

// The type is not given by every phone.
it('knows a PDF by its name alone', async () => {
  open();
  await upload('MARCH.PDF', '');
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(extractPdfText).toHaveBeenCalledTimes(1);
});

it('says a PDF of an unknown bank cannot be read, and takes a CSV instead', async () => {
  BANKS.length = 0;
  open();
  await upload();
  expect(await screen.findByRole('alert')).toHaveTextContent(/cannot be read.*CSV/);
  await upload('march.csv', 'text/csv', 'Buchungstag;Verwendungszweck;Betrag\n05.03.2026;LIDL;-1,00');
  expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('passes on why a file could not be read', async () => {
  vi.mocked(extractPdfText).mockRejectedValue(new ImportError('NO_TEXT_LAYER'));
  open();
  await upload();
  expect(await screen.findByRole('alert')).toHaveTextContent('only images');
});

// Such as the reader not arriving over a bad connection: its own words would help nobody.
it('explains any other failure in words of its own', async () => {
  vi.mocked(extractPdfText).mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
  open();
  await upload();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(/Reload.*CSV/);
  expect(alert).not.toHaveTextContent('dynamically');
});

it('shows that it is reading, and takes no second file meanwhile', async () => {
  let finish: (text: string) => void = () => {};
  vi.mocked(extractPdfText).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  open();
  await upload();
  expect(screen.getByText('Reading the file…')).toHaveRole('status');
  expect(await picker()).toBeDisabled();
  finish('Test Bank');
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(screen.queryByText('Reading the file…')).not.toBeInTheDocument();
});

// The sign setting of an earlier CSV must not turn the PDF's amounts around.
it('takes the direction from the bank profile after a CSV with switched signs', async () => {
  open();
  await upload('march.csv', 'text/csv', 'Buchungstag;Verwendungszweck;Betrag\n05.03.2026;LIDL;1,00');
  await userEvent.click(screen.getByRole('checkbox', { name: 'Negative amounts are expenses' }));
  await userEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
  await upload();
  await screen.findByRole('list', { name: 'Rows to import' });
  await tab('Categorised');
  expect(items()[0]).toHaveTextContent('Expense');
});

// Only a CSV needs the settings, for the columns saved for its bank.
describe('while the settings are still on their way', () => {
  const CSV = 'Buchungstag;Verwendungszweck;Betrag\n05.03.2026;LIDL;-1,00';
  const saved = JSON.stringify({
    [JSON.stringify(['Buchungstag', 'Verwendungszweck', 'Betrag'])]: {
      mapping: { date: 0, note: 0, amount: 2, dateFormat: 'dd.MM.yyyy', decimal: ',' },
      negativeIsExpense: true,
    },
  });

  function openSlow() {
    const fakes = open();
    let arrive = () => {};
    const settings = new Promise((resolve) => {
      arrive = () => resolve({ currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0, importProfiles: saved });
    });
    const usual = fakes.call.getMockImplementation()!;
    fakes.call.mockImplementation((action, payload) => (action === 'getSettings' ? settings : usual(action, payload)));
    return { arrive: () => act(async () => arrive()) };
  }

  it('reads a PDF', async () => {
    openSlow();
    await upload();
    await screen.findByRole('list', { name: 'Rows to import' });
  });

  it('holds a CSV until they arrive, then fills in the saved columns', async () => {
    const { arrive } = openSlow();
    await upload('march.csv', 'text/csv', CSV);
    expect(await screen.findByText('Looking up your saved columns…')).toHaveRole('status');
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
    await arrive();
    expect(await screen.findByRole('combobox', { name: 'Description column' })).toHaveDisplayValue('Buchungstag');
    expect(screen.queryByText('Looking up your saved columns…')).not.toBeInTheDocument();
  });

  it('drops the waiting CSV when a PDF is chosen instead', async () => {
    const { arrive } = openSlow();
    await upload('march.csv', 'text/csv', CSV);
    await screen.findByText('Looking up your saved columns…');
    await upload();
    await screen.findByRole('list', { name: 'Rows to import' });
    await arrive();
    expect(screen.getByText('march.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Description column' })).not.toBeInTheDocument();
  });
});

it('does not import a doubtful row until the user has chosen', async () => {
  const doubt = (note: string) => ({ date: '2026-03-05', note, signedCents: -10000, check: 'Could be the cash withdrawal.' });
  BANKS.splice(0, BANKS.length, { ...bank, parse: () => [doubt('LIDL one'), doubt('LIDL two')] });
  open();
  await upload();
  await screen.findByRole('list', { name: 'Rows to import' });
  const include = (i: number) => within(items()[i]).getByRole('checkbox', { name: 'Import this row' });
  expect(items()[0]).toHaveTextContent('Could be the cash withdrawal.');
  expect(include(0)).not.toBeChecked();
  expect(screen.getByRole('button', { name: /^Import \d+ rows?$/ })).toBeDisabled();
  expect(screen.getByText('Choose whether to import each row marked to check.')).toBeInTheDocument();

  await userEvent.click(within(items()[0]).getByRole('button', { name: 'Leave it out' }));
  expect(screen.getByRole('button', { name: /^Import \d+ rows?$/ })).toBeDisabled();
  await userEvent.click(within(items()[0]).getByRole('button', { name: 'Import it' }));
  await tab('Ignored');
  expect(include(0)).not.toBeChecked();
  await tab('Categorised');
  expect(include(0)).toBeChecked();
  expect(screen.getByRole('button', { name: 'Import 1 row' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Leave it out' })).not.toBeInTheDocument();
});

it('lets a doubtful row with too long a description be left out', async () => {
  const long = { date: '2026-03-05', note: 'LIDL '.padEnd(1001, 'x'), signedCents: -10000, check: 'Could be the cash withdrawal.' };
  BANKS.splice(0, BANKS.length, { ...bank, parse: () => [long, { date: '2026-03-07', note: 'LIDL two', signedCents: -100 }] });
  open();
  await upload();
  await screen.findByRole('list', { name: 'Rows to import' });
  expect(within(items()[0]).getByRole('button', { name: 'Import it' })).toBeDisabled();
  await userEvent.click(within(items()[0]).getByRole('button', { name: 'Leave it out' }));
  expect(screen.getByRole('button', { name: 'Import 1 row' })).toBeEnabled();
});
