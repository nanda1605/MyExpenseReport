import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { ImportBatch } from '../../domain/types';
import { dataFakes, renderData } from '../../test/renderData';

const batch = (change: Partial<ImportBatch> = {}): ImportBatch => ({
  batchId: 'batch-0001',
  filename: 'march.csv',
  importedAt: '2026-03-10T12:00:00.000Z',
  importedBy: 'partner1@example.com',
  rowCount: 110,
  skippedDuplicates: 10,
  status: 'active',
  ...change,
});

function open(batches: ImportBatch[], refuse = false) {
  const state = batches.map((b) => ({ ...b }));
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listImports') return state.map((b) => ({ ...b }));
    if (action === 'listUsers') return [{ email: 'partner1@example.com', displayName: 'Partner 1', color: '#0f766e' }];
    if (action === 'undoImport') {
      if (refuse) throw new ApiError('NOT_FOUND', 'No such import');
      state.find((b) => b.batchId === (payload as ImportBatch).batchId)!.status = 'undone';
      return { removed: 110 };
    }
    return [];
  });
  const view = renderData(
    <MemoryRouter initialEntries={['/other/import/history']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return { ...fakes, view: view.view, setAuth: view.setAuth };
}

const items = async () => within(await screen.findByRole('list', { name: 'Imports' })).getAllByRole('listitem');
// The query library remembers an offline event, so it is told that the connection is back.
afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event('online'));
});
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const undos = (call: ReturnType<typeof dataFakes>['call']) => call.mock.calls.filter(([action]) => action === 'undoImport');

it('lists each import with its file, date, importer and counts', async () => {
  open([batch(), batch({ batchId: 'batch-0002', filename: 'feb.csv', status: 'undone' })]);
  const [first, second] = await items();
  expect(first).toHaveTextContent('march.csv');
  expect(first).toHaveTextContent('10.3.2026');
  expect(await within(first).findByText('Partner 1')).toBeInTheDocument();
  expect(first).toHaveTextContent('110 added, 10 skipped');
  expect(second).toHaveTextContent('Undone');
  expect(within(second).queryByRole('button')).not.toBeInTheDocument();
});

it('asks before undoing, then shows the import as undone', async () => {
  const { call } = open([batch()]);
  await items();
  await click('Undo march.csv');
  await click('Keep');
  expect(undos(call)).toHaveLength(0);
  await click('Undo march.csv');
  await click('Yes, undo');
  expect(await screen.findByText('Undone')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('110 transactions removed.');
  expect(undos(call)).toEqual([['undoImport', { batchId: 'batch-0001' }]]);
});

it('says why an undo failed', async () => {
  open([batch()], true);
  await items();
  await click('Undo march.csv');
  await click('Yes, undo');
  expect(await screen.findByRole('alert')).toHaveTextContent('No such import');
});

it('cannot undo without a connection', async () => {
  const { setAuth } = open([batch()]);
  await items();
  setAuth({ status: 'offline' });
  expect(screen.getByRole('button', { name: 'Undo march.csv' })).toBeDisabled();
});

it('notices the browser going offline', async () => {
  open([batch()]);
  await items();
  await click('Undo march.csv');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event('offline')));
  expect(screen.getByRole('button', { name: 'Yes, undo' })).toBeDisabled();
});

it('says when there are none', async () => {
  open([]);
  expect(await screen.findByText('Nothing has been imported yet.')).toBeInTheDocument();
});
