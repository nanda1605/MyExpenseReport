import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Budget, Category } from '../../domain/types';
import { todayLocal } from '../../lib/dates';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

const category = (id: string, name: string, change: Partial<Category> = {}): Category => ({
  id,
  name,
  type: 'expense',
  icon: '🛒',
  color: '#111111',
  order: 0,
  archived: false,
  ...change,
});
const CATEGORIES = [category('food', 'Food'), category('rent', 'Rent'), category('old', 'Old', { archived: true }), category('salary', 'Salary', { type: 'income' })];
const month = todayLocal().slice(0, 7);
const text = (node: HTMLElement) => node.textContent!.replace(/\s/g, ' ');

function open(budgets: Budget[] = [], fail?: ApiError, held?: Promise<void>) {
  const stored = [...budgets];
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'getBudgets') {
      if (fail) throw fail;
      return [...stored];
    }
    if (action === 'saveBudget') {
      const saved = payload as Budget;
      const at = stored.findIndex((b) => b.category === saved.category && b.month === saved.month);
      if (at >= 0) stored[at] = saved;
      else stored.push(saved);
      return held ? held.then(() => saved) : saved;
    }
    if (action === 'listTransactions') {
      return [
        tx({ id: '1', date: `${month}-01`, category: 'food', amountCents: 12000 }),
        tx({ id: '2', date: `${month}-01`, category: 'rent', amountCents: 40000 }),
      ];
    }
    return [];
  });
  renderData(
    <MemoryRouter initialEntries={['/other/budget']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return fakes;
}

const row = (name: string) => within(screen.getByRole('list', { name: 'Budgets' })).getByRole('listitem', { name });
const saves = (call: ReturnType<typeof dataFakes>['call']) => call.mock.calls.filter(([action]) => action === 'saveBudget').map(([, b]) => b);
const form = () => ({
  category: screen.getByRole('combobox', { name: 'Category' }),
  amount: screen.getByRole('textbox', { name: 'Budget (€)' }),
  save: screen.getByRole('button', { name: 'Save budget' }),
});

it('shows each budget with what is spent, and says in words when it is over', async () => {
  open([
    { category: 'food', month: 'default', amountCents: 20000 },
    { category: 'rent', month: 'default', amountCents: 35000 },
  ]);
  await waitFor(() => expect(text(row('Food'))).toContain('120,00 € of 200,00 €'));
  expect(text(row('Food'))).toContain('80,00 € left');
  expect(within(row('Food')).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
  expect(text(row('Rent'))).toContain('Over by 50,00 €');
  // The bar stops at full.
  expect(within(row('Rent')).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
});

it('offers expense categories that are in use', async () => {
  open();
  await screen.findByText('No budgets for this month yet.');
  const names = within(form().category).getAllByRole('option').map((o) => o.textContent);
  expect(names).toEqual(['Choose a category', 'Food', 'Rent']);
});

it('sets a budget for every month', async () => {
  const { call } = open();
  await screen.findByText('No budgets for this month yet.');
  expect(form().save).toBeDisabled();
  await userEvent.selectOptions(form().category, 'Food');
  await userEvent.type(form().amount, '150');
  await userEvent.click(form().save);
  await waitFor(() => expect(saves(call)).toEqual([{ category: 'food', month: 'default', amountCents: 15000 }]));
  await waitFor(() => expect(text(row('Food'))).toContain('of 150,00 €'));
  expect(form().amount).toHaveValue('');
});

it('sets a budget for the month in view only', async () => {
  const { call } = open();
  await screen.findByText('No budgets for this month yet.');
  await userEvent.selectOptions(form().category, 'Food');
  await userEvent.type(form().amount, '99,50');
  await userEvent.click(screen.getByRole('radio', { name: /Only/ }));
  await userEvent.click(form().save);
  await waitFor(() => expect(saves(call)).toEqual([{ category: 'food', month, amountCents: 9950 }]));
});

it('fills the form from a budget, and removes it', async () => {
  const { call } = open([{ category: 'food', month: 'default', amountCents: 20000 }]);
  await waitFor(() => expect(row('Food')).toBeInTheDocument());
  await userEvent.click(within(row('Food')).getByRole('button', { name: 'Edit Food' }));
  expect(form().category).toHaveValue('food');
  expect(form().amount).toHaveValue('200,00');
  await userEvent.click(screen.getByRole('button', { name: 'Remove budget' }));
  await waitFor(() => expect(saves(call)).toEqual([{ category: 'food', month: 'default', amountCents: 0 }]));
  await screen.findByText('No budgets for this month yet.');
});

it('drops an edit when the month changes, so it cannot be saved to another month', async () => {
  open([{ category: 'food', month, amountCents: 20000 }]);
  await waitFor(() => expect(row('Food')).toBeInTheDocument());
  await userEvent.click(within(row('Food')).getByRole('button', { name: 'Edit Food' }));
  await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(form().category).toHaveValue('');
  expect(form().amount).toHaveValue('');
  expect(screen.getByRole('radio', { name: 'Every month' })).toBeChecked();
  expect(form().save).toBeDisabled();
});

it('takes no other change until a save has settled', async () => {
  let settle = () => {};
  const held = new Promise<void>((resolve) => (settle = resolve));
  const { call } = open(
    [
      { category: 'food', month: 'default', amountCents: 20000 },
      { category: 'rent', month: 'default', amountCents: 35000 },
    ],
    undefined,
    held,
  );
  await waitFor(() => expect(row('Food')).toBeInTheDocument());
  await userEvent.click(within(row('Food')).getByRole('button', { name: 'Edit Food' }));
  await userEvent.click(form().save);

  const locked = () => {
    expect(within(row('Rent')).getByRole('button', { name: 'Edit Rent' })).toBeDisabled();
    expect(form().category).toBeDisabled();
    expect(form().amount).toBeDisabled();
    expect(form().save).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  };
  locked();
  // Also after leaving the screen and coming back.
  await userEvent.click(screen.getByRole('link', { name: /Calendar/ }));
  await userEvent.click(screen.getByRole('link', { name: /Report/ }));
  await userEvent.click(screen.getByRole('link', { name: 'Other' }));
  await userEvent.click(screen.getByRole('link', { name: 'Budget' }));
  await waitFor(() => expect(row('Food')).toBeInTheDocument());
  locked();

  settle();
  await waitFor(() => expect(form().amount).toBeEnabled());
  expect(within(row('Rent')).getByRole('button', { name: 'Edit Rent' })).toBeEnabled();
  expect(saves(call)).toHaveLength(1);
});

it('says so when the server does not know budgets yet', async () => {
  open([], new ApiError('UNKNOWN_ACTION', 'Unknown action'));
  expect(await screen.findByRole('alert')).toHaveTextContent('The server has to be updated');
});
