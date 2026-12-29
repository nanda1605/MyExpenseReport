import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import { todayLocal } from '../../lib/dates';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';
import { saveFile } from './saveFile';

vi.mock('./saveFile', () => ({ saveFile: vi.fn(async () => {}) }));
beforeEach(() => vi.mocked(saveFile).mockClear());

async function open(fail = false) {
  const fakes = dataFakes((action) => {
    if (action === 'listCategories') return [{ id: 'food', name: 'Food', type: 'expense', icon: '', color: '#000', order: 0, archived: false }];
    if (action === 'listTransactions') {
      if (fail) throw new ApiError('VALIDATION', 'refused by the server');
      return [tx({ id: '1', date: '2019-05-05' }), tx({ id: '2', deleted: true })];
    }
    return [];
  });
  renderData(
    <MemoryRouter initialEntries={['/other/export']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  await screen.findByRole('heading', { name: 'Export' });
  return fakes;
}
const lists = (call: ReturnType<typeof dataFakes>['call']) => call.mock.calls.filter(([action]) => action === 'listTransactions');

it('loads everything only when asked, then saves it', async () => {
  const { call } = await open();
  expect(lists(call)).toHaveLength(0);
  await userEvent.click(screen.getByRole('button', { name: 'Export all entries' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Save CSV (1 entry)' }));
  expect(lists(call).map(([, range]) => range)).toEqual([{ from: '0000-01-01', to: '9999-12-31' }]);

  const [blob, name] = vi.mocked(saveFile).mock.calls[0];
  expect(name).toBe(`expenses-${todayLocal()}.csv`);
  expect(await blob.text()).toContain('2019-05-05;expense;-12,50;Food;food;Lidl;Partner 1');
});

it('does not pass for a backup', async () => {
  await open();
  expect(screen.queryByText(/as a backup/)).not.toBeInTheDocument();
  expect(screen.getByText(/does not bring back categories or who entered them/)).toBeInTheDocument();
});

it('offers no file when the entries cannot be loaded', async () => {
  await open(true);
  await userEvent.click(screen.getByRole('button', { name: 'Export all entries' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('refused by the server'));
  expect(screen.queryByRole('button', { name: /Save CSV/ })).not.toBeInTheDocument();
});
