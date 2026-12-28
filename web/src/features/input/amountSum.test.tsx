import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';
import { EditTransactionSheet } from '../calendar/EditTransactionSheet';
import { InputForm } from './InputForm';

const CATEGORIES = [{ id: 'food', name: 'Food', type: 'expense', icon: '🛒', color: '#111111', order: 0, archived: false }];
const fakes = () =>
  dataFakes((action, payload) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'addTransaction') return payload;
    return [];
  });

const amount = () => screen.getByRole('textbox', { name: /Amount/ });
const plus = () => screen.getByRole('button', { name: 'Add another amount' });

describe('on the input screen', () => {
  function open() {
    const server = fakes();
    renderData(
      <MemoryRouter>
        <InputForm defaultDate="2026-03-05" />
      </MemoryRouter>,
      server,
    );
    return server;
  }

  it('adds up the amounts typed with the plus button, and saves the total', async () => {
    const { call } = open();
    await userEvent.click(await screen.findByRole('button', { name: /Food/ }));
    await userEvent.type(amount(), '12,50');
    await userEvent.click(plus());
    expect(amount()).toHaveFocus();
    await userEvent.keyboard('3');
    await userEvent.click(plus());
    await userEvent.keyboard('0,75');
    expect(amount()).toHaveValue('12,50+3+0,75');
    expect(screen.getByText('= 16,25 €', { normalizer: (s) => s.replace(/\s/g, ' ') })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(call.mock.calls.find(([action]) => action === 'addTransaction')?.[1]).toMatchObject({ amountCents: 1625 }),
    );
  });

  it('counts an amount with a plus still open', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: /Food/ }));
    await userEvent.type(amount(), '12,50+');
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it.each(['12,50+x', '+5', '12,50++3', '5+-3'])('refuses %s', async (text) => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: /Food/ }));
    await userEvent.type(amount(), text);
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount');
  });

  // With the caret left inside the first amount, the next digits would change that one.
  it.each(['12,50', '12,50+'])('goes on at the end of %s, wherever the caret was', async (text) => {
    open();
    await screen.findByRole('button', { name: /Food/ });
    await userEvent.type(amount(), text);
    (amount() as HTMLInputElement).setSelectionRange(1, 1);
    await userEvent.click(plus());
    await userEvent.keyboard('3');
    expect(amount()).toHaveValue('12,50+3');
  });

  it('puts no plus where there is no amount yet, or one is already open', async () => {
    open();
    await screen.findByRole('button', { name: /Food/ });
    await userEvent.click(plus());
    expect(amount()).toHaveValue('');
    await userEvent.type(amount(), '2');
    await userEvent.click(plus());
    await userEvent.click(plus());
    expect(amount()).toHaveValue('2+');
  });
});

// Opened from the calendar, to add to what was entered before.
it('adds to a saved amount in the edit sheet', async () => {
  const onSave = vi.fn();
  renderData(
    <MemoryRouter>
      <EditTransactionSheet
        transaction={tx({ amountCents: 1000, category: 'food' })}
        returnTo={{ current: null }}
        onSave={onSave}
        onDelete={() => {}}
        onClose={() => {}}
      />
    </MemoryRouter>,
    fakes(),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Add another amount' }));
  await userEvent.keyboard('2,50');
  expect(amount()).toHaveValue('10,00+2,50');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith({ amountCents: 1250 });
});
