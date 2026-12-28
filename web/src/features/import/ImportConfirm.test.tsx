import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import { txHash } from '../../domain/hash';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

const CATEGORIES = [{ id: 'food', name: 'Food', type: 'expense', icon: '🛒', color: '#111111', order: 0, archived: false }];
const RULES = [{ id: 'rule-0001', pattern: 'lidl', category: 'food', order: 0, isRegex: false }];
const EXISTING = [tx({ date: '2026-03-06', note: 'Miete', hash: txHash('2026-03-06', 80000, 'Miete') })];
const HEAD = 'Buchungstag;Verwendungszweck;Betrag';
const CSV = [HEAD, '05.03.2026;LIDL Berlin;-12,50', '06.03.2026;Miete;-800,00'].join('\n');

interface Sent {
  batchId: string;
  filename: string;
  rows: unknown[];
}

// `failures` are thrown by importStatement, one per call, before it succeeds.
async function preview(csv = CSV, failures: ApiError[] = [], saveCache?: () => Promise<void>) {
  const sent: Sent[] = [];
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listRules') return RULES;
    if (action === 'getSettings') return {};
    if (action === 'listTransactions') return EXISTING;
    if (action === 'importStatement') {
      sent.push(payload);
      const failure = failures.shift();
      if (failure) throw failure;
      return { batchId: (payload as Sent).batchId, added: 1, skipped: 1 };
    }
    return [];
  });
  const view = renderData(
    <MemoryRouter initialEntries={['/other/import']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
    {},
    saveCache,
  );
  const input = await screen.findByLabelText('Bank statement (CSV or PDF)');
  await waitFor(() => expect(input).toBeEnabled());
  await userEvent.upload(input, new File([csv], 'march.csv', { type: 'text/csv' }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('list', { name: 'Rows to import' });
  await waitFor(() => expect(screen.queryByText(/Checking for duplicates/)).not.toBeInTheDocument());
  return { ...view, sent };
}

const confirm = () => screen.getByRole('button', { name: /^Import \d+ rows?$/ });
// The query library remembers an offline event, so it is told that the connection is back.
afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event('online'));
});
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

it('sends the rows and shows what was added and skipped', async () => {
  const { sent } = await preview();
  await userEvent.click(confirm());
  expect(await screen.findByText('1 added, 1 skipped.')).toBeInTheDocument();
  expect(sent).toEqual([
    {
      batchId: expect.stringMatching(/^[A-Za-z0-9-]{36}$/),
      filename: 'march.csv',
      rows: [
        { date: '2026-03-05', note: 'LIDL Berlin', amountCents: 1250, type: 'expense', category: 'food', force: false },
        { date: '2026-03-06', note: 'Miete', amountCents: 80000, type: 'expense', category: null, force: false, skip: true },
      ],
    },
  ]);
  await click('Import another file');
  expect(screen.getByLabelText('Bank statement (CSV or PDF)')).toBeInTheDocument();
});

it('waits for every chosen row to have a category', async () => {
  await preview(`${CSV}\n07.03.2026;Kiosk;-3,00`);
  expect(confirm()).toBeDisabled();
  expect(screen.getByText('Assign a category to every row you are importing.')).toBeInTheDocument();
  const rows = within(screen.getByRole('list', { name: 'Rows to import' })).getAllByRole('listitem');
  await userEvent.selectOptions(within(rows[0]).getByRole('combobox', { name: 'Category' }), 'Food');
  expect(confirm()).toBeEnabled();
});

it('has nothing to import when every row is left out', async () => {
  await preview([HEAD, '06.03.2026;Miete;-800,00'].join('\n'));
  expect(screen.getByRole('button', { name: 'Import 0 rows' })).toBeDisabled();
});

it('needs a connection', async () => {
  const { setAuth } = await preview();
  setAuth({ status: 'offline' });
  expect(confirm()).toBeDisabled();
  expect(screen.getByText('Import needs a connection.')).toBeInTheDocument();
});

it('repeats the very same request after a lost reply', async () => {
  const { sent } = await preview(CSV, [new ApiError('NETWORK', 'Could not reach the server')]);
  await userEvent.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
  expect(screen.queryByRole('button', { name: 'Back to rows' })).not.toBeInTheDocument();
  await click('Try again');
  expect(await screen.findByText('1 added, 1 skipped.')).toBeInTheDocument();
  expect(sent[1]).toEqual(sent[0]);
});

it('goes back to the rows after a refusal, keeping them', async () => {
  const { sent } = await preview(`${CSV}\n07.03.2026;Lidl Sued;-3,00`, [new ApiError('VALIDATION', 'row 1: refused')]);
  const include = () => screen.getAllByRole('checkbox', { name: 'Import this row' })[1];
  await userEvent.click(include());
  await userEvent.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent('row 1: refused');
  await click('Back to rows');
  await userEvent.click(screen.getByRole('button', { name: /^Ignored \(/ }));
  expect(include()).not.toBeChecked();
  await userEvent.click(confirm());
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1].batchId).not.toBe(sent[0].batchId);
});

const lost = () => new ApiError('NETWORK', 'Could not reach the server');
const link = (name: string) => userEvent.click(screen.getByRole('link', { name }));

it.each([
  ['the history', async () => link('Import history')],
  ['another tab', async () => link('Calendar')],
])('keeps an unconfirmed import after a visit to %s', async (_, leave) => {
  const { sent } = await preview(CSV, [lost()]);
  await userEvent.click(confirm());
  await screen.findByRole('alert');
  await leave();
  await link('Other');
  await link('Import');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
  expect(screen.queryByLabelText('Bank statement (CSV or PDF)')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Choose another file' })).not.toBeInTheDocument();
  await click('Try again');
  expect(await screen.findByText('1 added, 1 skipped.')).toBeInTheDocument();
  expect(sent[1]).toEqual(sent[0]);
});

it('gives up an unconfirmed import only after asking', async () => {
  await preview(CSV, [lost()]);
  await userEvent.click(confirm());
  await screen.findByRole('alert');
  await click('Give up');
  await click('Keep trying');
  await click('Give up');
  await click('Yes, give up');
  expect(screen.getByLabelText('Bank statement (CSV or PDF)')).toBeInTheDocument();
});

// The browser going offline does not change who is signed in.
function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event('offline')));
}

it('notices the browser going offline', async () => {
  await preview();
  goOffline();
  expect(confirm()).toBeDisabled();
  expect(screen.getByText('Import needs a connection.')).toBeInTheDocument();
});

it('sends nothing until the request is saved on the device', async () => {
  let saved = () => {};
  const { sent } = await preview(CSV, [], () => new Promise<void>((resolve) => (saved = resolve)));
  await userEvent.click(confirm());
  expect(screen.getByText('Importing…')).toBeInTheDocument();
  expect(sent).toEqual([]);
  await act(async () => saved());
  expect(await screen.findByText('1 added, 1 skipped.')).toBeInTheDocument();
});

it('sends nothing if the request cannot be saved', async () => {
  const { sent } = await preview(CSV, [], () => Promise.reject(new Error('quota')));
  await userEvent.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved on this device');
  expect(screen.getByText('Nothing was imported.')).toBeInTheDocument();
  expect(sent).toEqual([]);
});

it('says the server needs updating if it does not know the action', async () => {
  await preview(CSV, [new ApiError('UNKNOWN_ACTION', 'Unknown action')]);
  await userEvent.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent('The server has to be updated');
  expect(screen.getByText('Nothing was imported.')).toBeInTheDocument();
});
