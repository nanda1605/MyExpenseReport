import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';
import { exportReport } from '../settings/exportReport';
import { saveFile } from '../settings/saveFile';

vi.mock('./DonutChart', () => ({ default: () => <svg data-testid="donut" /> }));
vi.mock('./MonthlyBars', () => ({ default: () => null }));
vi.mock('../settings/saveFile', () => ({ saveFile: vi.fn(async () => {}) }));
vi.mock('../settings/exportReport', () => ({ exportReport: vi.fn(async () => new Blob(['x'])) }));
beforeEach(() => {
  vi.mocked(saveFile).mockClear();
  vi.mocked(exportReport).mockClear();
});

function open(path: string) {
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listCategories') return [{ id: 'food', name: 'Food', type: 'expense', icon: '', color: '#123456', order: 0, archived: false }];
    if (action === 'listTransactions') {
      const { from, to } = payload as { from: string; to: string };
      return [tx({ date: '2026-03-05', amountCents: 30000 })].filter((t) => t.date >= from && t.date <= to);
    }
    if (action === 'getBalanceBefore') return { cents: 0 };
    return {};
  });
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
}
const click = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));

it.each([
  ['/report?month=2026-03', 'report-2026-03-expense', 'March 2026 · Expense'],
  ['/report?view=annual&year=2026', 'report-2026-expense', '2026 · Expense'],
])('saves the report at %s as CSV, image and PDF', async (path, name, title) => {
  open(path);
  await screen.findByTestId('donut');

  await click('Export');
  await click('CSV');
  const [csv, file] = vi.mocked(saveFile).mock.calls[0];
  expect(file).toBe(`${name}.csv`);
  expect(await csv.text()).toContain('Food;300,00;100');

  for (const format of ['png', 'pdf'] as const) {
    const saved = vi.mocked(saveFile).mock.calls.length;
    await click(format.toUpperCase());
    // Making it takes too long to share on the same tap, so saving is asked for again.
    const save = await screen.findByRole('button', { name: `Save ${format.toUpperCase()}` });
    expect(saveFile).toHaveBeenCalledTimes(saved);
    await userEvent.click(save);
    await waitFor(() => expect(vi.mocked(saveFile).mock.calls.at(-1)![1]).toBe(`${name}.${format}`));
    const [report, asked] = vi.mocked(exportReport).mock.calls.at(-1)!;
    expect(asked).toBe(format);
    expect(report.title).toBe(title);
    expect(report.svg).toBe(screen.getByTestId('donut'));
    expect(report.lines).toMatchObject([{ name: 'Food', cents: 30000, percent: 100, color: '#123456' }]);
  }
});

it('drops a prepared file when another month is shown', async () => {
  open('/report?month=2026-03');
  await screen.findByTestId('donut');
  await click('Export');
  await click('PNG');
  await screen.findByRole('button', { name: 'Save PNG' });
  await click('Previous month');
  await click('Next month');
  await screen.findByTestId('donut');
  expect(screen.queryByRole('button', { name: 'Save PNG' })).not.toBeInTheDocument();
});

it('says so when a prepared file cannot be saved', async () => {
  vi.mocked(saveFile).mockRejectedValueOnce(new Error('not allowed'));
  open('/report?month=2026-03');
  await screen.findByTestId('donut');
  await click('Export');
  await click('PDF');
  await click('Save PDF');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not export: not allowed');
  // The next try starts clean.
  await click('Save PDF');
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

it('says so when the image cannot be made', async () => {
  vi.mocked(exportReport).mockRejectedValueOnce(new Error('no canvas'));
  open('/report?month=2026-03');
  await screen.findByTestId('donut');
  await click('Export');
  await click('PNG');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not export: no canvas');
});
