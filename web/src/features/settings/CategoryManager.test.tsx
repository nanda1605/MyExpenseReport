import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Auth } from '../../auth/useAuth';
import type { Category } from '../../domain/types';
import { todayLocal } from '../../lib/dates';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

const category = (id: string, name: string, order: number, change: Partial<Category> = {}): Category => ({
  id,
  name,
  type: 'expense',
  icon: '🛒',
  color: '#b91c1c',
  order,
  archived: false,
  ...change,
});

function server(saving: (patch: Partial<Category>) => unknown = () => undefined) {
  let categories = [
    category('food', 'Food', 0),
    category('rent', 'Rent', 1),
    category('fuel', 'Fuel', 2),
    category('salary', 'Salary', 0, { type: 'income' }),
  ];
  const rows = [tx({ id: 'tx-lidl-0001', date: todayLocal(), note: 'Lidl', category: 'food' })];
  return dataFakes(async (action, payload: never) => {
    if (action === 'listTransactions') return rows;
    if (action === 'listCategories') return categories.map((c) => ({ ...c }));
    if (action === 'reorderCategories') {
      const { ids } = payload as { ids: string[] };
      await saving({});
      categories = categories.map((c) => (ids.includes(c.id) ? { ...c, order: ids.indexOf(c.id) } : c));
      return categories;
    }
    if (action !== 'saveCategory') return [];
    const patch = payload as Partial<Category> & { id: string };
    await saving(patch);
    const known = categories.some((c) => c.id === patch.id);
    categories = known
      ? categories.map((c) => (c.id === patch.id ? { ...c, ...patch } : c))
      : [...categories, category(patch.id, patch.name!, 9, patch)];
    return categories.find((c) => c.id === patch.id);
  });
}

async function open(fakes = server(), { path = '/other/categories', auth = {} as Partial<Auth> } = {}) {
  const view = renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
    auth,
  );
  return view;
}

const names = (list = 'Categories') =>
  within(screen.getByRole('list', { name: list }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('[data-name]')!.textContent);
const button = (name: string) => screen.findByRole('button', { name });
const saves = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls.filter(([action]) => action === 'saveCategory').map(([, payload]) => payload);
const moves = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls.filter(([action]) => action === 'reorderCategories').map(([, payload]) => payload);
const newName = () => screen.getByRole('textbox', { name: 'New category' });

it('lists the categories of one type in order', async () => {
  await open();
  await button('Rename Food');
  expect(names()).toEqual(['Food', 'Rent', 'Fuel']);
  await userEvent.click(screen.getByRole('button', { name: 'Income' }));
  expect(names()).toEqual(['Salary']);
});

it('adds a category of the shown type', async () => {
  const { call } = await open();
  await button('Rename Food');
  await userEvent.click(screen.getByRole('button', { name: 'Income' }));
  await userEvent.type(newName(), '  Bonus ');
  await userEvent.type(screen.getByRole('textbox', { name: 'Icon' }), '🎁');
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));

  await waitFor(() => expect(names()).toEqual(['Salary', 'Bonus']));
  expect(saves(call)).toEqual([{ id: expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/), name: 'Bonus', type: 'income', icon: '🎁' }]);
  expect(newName()).toHaveValue('');
});

it('keeps what was typed, and its id, when adding fails', async () => {
  let fail = true;
  const fakes = server(() => {
    if (fail) throw new ApiError('VALIDATION', 'there is already a category with this name');
  });
  await open(fakes);
  await button('Rename Food');
  await userEvent.type(newName(), 'Food');
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already a category');
  expect(newName()).toHaveValue('Food');

  fail = false;
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(newName()).toHaveValue(''));
  const [first, second] = saves(fakes.call) as { id: string }[];
  expect(second.id).toBe(first.id);
});

it('renames, sending only what changed', async () => {
  const { call } = await open();
  await userEvent.click(await button('Rename Food'));
  const name = screen.getByRole('textbox', { name: 'Name' });
  await userEvent.clear(name);
  await userEvent.type(name, 'Eating out');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(names()).toEqual(['Eating out', 'Rent', 'Fuel']));
  expect(saves(call)).toEqual([{ id: 'food', name: 'Eating out' }]);
});

it('leaves alone a field that someone else changed while it was being renamed', async () => {
  const fakes = server();
  const { call } = await open(fakes);
  await userEvent.click(await button('Rename Food'));
  // The list reloads with a partner's new icon while the form is open.
  await act(() => fakes.api.call('saveCategory', { id: 'food', icon: '🥗' }));
  await act(() => fakes.client.invalidateQueries({ queryKey: ['categories'] }));
  call.mockClear();

  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' out');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(saves(call)).toEqual([{ id: 'food', name: 'Food out' }]));
});

it('reorders, one move at a time', async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const { call } = await open(server(() => answered));
  await userEvent.click(await button('Move Fuel up'));
  expect(screen.getByRole('button', { name: 'Move Rent down' })).toBeDisabled();
  await act(async () => answer());

  await waitFor(() => expect(names()).toEqual(['Food', 'Fuel', 'Rent']));
  expect(moves(call)).toEqual([{ ids: ['food', 'fuel', 'rent'] }]);
  expect(saves(call)).toEqual([]);
  expect(screen.getByRole('button', { name: 'Move Food up' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move Rent down' })).toBeDisabled();
});

it('keeps the old order, and says why, when a move fails', async () => {
  const { call } = await open(
    server(() => {
      throw new ApiError('INTERNAL', 'Internal error');
    }),
  );
  await userEvent.click(await button('Move Fuel up'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Internal error');
  expect(names()).toEqual(['Food', 'Rent', 'Fuel']);
  expect(moves(call)).toHaveLength(1);
});

it('archives and restores; an archived one leaves the grid but stays named in history', async () => {
  const { call } = await open();
  await userEvent.click(await button('Archive Food'));
  await waitFor(() => expect(names('Archived')).toEqual(['Food']));
  expect(names()).toEqual(['Rent', 'Fuel']);
  expect(saves(call)).toEqual([{ id: 'food', archived: true }]);

  await userEvent.click(screen.getByRole('link', { name: 'Input' }));
  expect(await screen.findByRole('button', { name: 'Rent' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Food' })).not.toBeInTheDocument();
  await userEvent.type(screen.getByRole('textbox', { name: 'Note' }), 'Li');
  expect(await screen.findByRole('button', { name: /Lidl/ })).toHaveTextContent('Food');

  await userEvent.click(screen.getByRole('link', { name: 'Other' }));
  await userEvent.click(screen.getByRole('link', { name: 'Categories' }));
  await userEvent.click(await button('Restore Food'));
  await waitFor(() => expect(names()).toEqual(['Food', 'Rent', 'Fuel']));
});

it('is reached from the Edit tile on Input', async () => {
  await open(server(), { path: '/' });
  await userEvent.click(await screen.findByRole('link', { name: 'Edit' }));
  expect(screen.getByRole('heading', { name: 'Categories' })).toBeInTheDocument();
});

it('cannot change anything without a connection', async () => {
  const fakes = server();
  fakes.client.setQueryData(['categories'], [category('food', 'Food', 0)]);
  await open(fakes, { auth: { status: 'offline' } });
  expect(await button('Rename Food')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Archive Food' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  expect(screen.getByText('Connect to change the categories.')).toBeInTheDocument();
});
