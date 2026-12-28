import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Category, Rule } from '../../domain/types';
import { dataFakes, renderData } from '../../test/renderData';

const category = (id: string, name: string, archived = false): Category => ({
  id,
  name,
  type: 'expense',
  icon: '🛒',
  color: '#111111',
  order: 0,
  archived,
});
const CATEGORIES = [category('food', 'Food'), category('rent', 'Rent'), category('old', 'Old', true)];

const rule = (id: string, pattern: string, order: number, change: Partial<Rule> = {}): Rule => ({
  id,
  pattern,
  category: 'food',
  order,
  isRegex: false,
  ...change,
});
const RULES = [rule('rule-0001', 'LIDL', 0), rule('rule-0002', 'ALDI', 1), rule('rule-0003', '^Miete', 2, { isRegex: true, category: 'rent' })];

// A small Sheet. `failures` refuses an action that many times.
function open(rules: Rule[] = RULES, failures: Record<string, number> = {}) {
  const state = { rules: rules.map((r) => ({ ...r })) };
  const fakes = dataFakes((action, payload: never) => {
    const body = payload as Rule & { ids: string[] };
    if (failures[action] > 0) {
      failures[action] -= 1;
      throw new ApiError('VALIDATION', 'refused by the server');
    }
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listRules') return [...state.rules].sort((a, b) => a.order - b.order);
    if (action === 'saveRule') {
      const found = state.rules.find((r) => r.id === body.id);
      if (found) Object.assign(found, body);
      else state.rules.push({ ...body, order: state.rules.length });
    }
    if (action === 'deleteRule') state.rules = state.rules.filter((r) => r.id !== body.id);
    if (action === 'reorderRules') body.ids.forEach((id, order) => (state.rules.find((r) => r.id === id)!.order = order));
    return {};
  });
  renderData(
    <MemoryRouter initialEntries={['/other/rules']}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return fakes;
}

const items = () => within(screen.getByRole('list', { name: 'Rules' })).getAllByRole('listitem');
const patterns = () => items().map((item) => item.querySelector('[data-pattern]')?.textContent);
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const writes = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls.filter(([action]) => !action.startsWith('list'));

async function loaded(...args: Parameters<typeof open>) {
  const view = open(...args);
  await screen.findByRole('list', { name: 'Rules' });
  await screen.findByRole('option', { name: 'Food' });
  return view;
}

const pattern = () => screen.getByRole('textbox', { name: /Note contains|Regular expression/ });
const chooseCategory = (name: string) => userEvent.selectOptions(screen.getByRole('combobox', { name: 'Category' }), name);

it('lists the rules in order, with their category', async () => {
  await loaded();
  expect(patterns()).toEqual(['LIDL', 'ALDI', '^Miete']);
  expect(items()[0]).toHaveTextContent('Food');
  expect(items()[2]).toHaveTextContent('Rent');
  expect(items()[2]).toHaveTextContent('Regular expression');
});

it('adds a rule and lists it', async () => {
  const { call } = await loaded();
  await userEvent.type(pattern(), ' REWE ');
  expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  expect(screen.queryByRole('option', { name: 'Old' })).not.toBeInTheDocument();
  await chooseCategory('Food');
  await click('Add');
  await waitFor(() => expect(patterns()).toEqual(['LIDL', 'ALDI', '^Miete', ' REWE ']));
  expect(writes(call)).toEqual([['saveRule', { id: expect.any(String), pattern: ' REWE ', category: 'food', isRegex: false }]]);
  expect(pattern()).toHaveValue('');
});

// "LIDL " does not match LIDLPLUS, so a space is part of the pattern.
it('keeps outer spaces when editing, and says they are there', async () => {
  const { call } = await loaded();
  await click('Edit LIDL');
  const form = screen.getByRole('form', { name: 'Edit LIDL' });
  expect(within(form).queryByText(/space at the start or end/)).not.toBeInTheDocument();
  await userEvent.type(within(form).getByRole('textbox'), ' ');
  expect(within(form).getByText(/space at the start or end/)).toBeInTheDocument();
  await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(writes(call)).toEqual([['saveRule', { id: 'rule-0001', pattern: 'LIDL ' }]]));
  await waitFor(() => expect(items()[0]).toHaveTextContent('space at the start or end'));
});

it('refuses a pattern of only spaces', async () => {
  await loaded();
  await chooseCategory('Food');
  await userEvent.type(pattern(), '   ');
  expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
});

it('keeps the form and its id after a refusal, so a retry cannot add twice', async () => {
  const { call } = await loaded(RULES, { saveRule: 1 });
  await userEvent.type(pattern(), 'REWE');
  await chooseCategory('Food');
  await click('Add');
  expect(await screen.findByRole('alert')).toHaveTextContent('refused by the server');
  expect(pattern()).toHaveValue('REWE');
  await click('Add');
  await waitFor(() => expect(patterns()).toHaveLength(4));
  const [first, second] = writes(call).map(([, body]) => (body as Rule).id);
  expect(second).toBe(first);
});

it('rejects a regular expression the importer cannot run', async () => {
  const { call } = await loaded();
  await userEvent.type(pattern(), 'LIDL(?= Berlin)');
  await chooseCategory('Food');
  // As plain text the same characters are fine.
  expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Regular expression' }));
  expect(await screen.findByText(/not a supported regular expression/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  expect(pattern()).toHaveAttribute('aria-invalid', 'true');
  expect(writes(call)).toEqual([]);
});

it('moves a rule with one request for the whole order', async () => {
  const { call } = await loaded();
  expect(screen.getByRole('button', { name: 'Move LIDL up' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move ^Miete down' })).toBeDisabled();
  await click('Move ALDI up');
  await waitFor(() => expect(patterns()).toEqual(['ALDI', 'LIDL', '^Miete']));
  expect(writes(call)).toEqual([['reorderRules', { ids: ['rule-0002', 'rule-0001', 'rule-0003'] }]]);
});

it('edits a rule, sending only what changed', async () => {
  const { call } = await loaded();
  await click('Edit LIDL');
  const form = screen.getByRole('form', { name: 'Edit LIDL' });
  expect(within(form).getByRole('textbox')).toHaveValue('LIDL');
  await userEvent.selectOptions(within(form).getByRole('combobox'), 'Rent');
  await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(items()[0]).toHaveTextContent('Rent'));
  expect(writes(call)).toEqual([['saveRule', { id: 'rule-0001', category: 'rent' }]]);
});

it('sends nothing for an edit that changed nothing', async () => {
  const { call } = await loaded();
  await click('Edit LIDL');
  await click('Save');
  expect(screen.queryByRole('form', { name: 'Edit LIDL' })).not.toBeInTheDocument();
  expect(writes(call)).toEqual([]);
});

it('asks before deleting', async () => {
  const { call } = await loaded();
  await click('Delete ALDI');
  expect(writes(call)).toEqual([]);
  await click('Keep');
  await click('Delete ALDI');
  await click('Yes, delete');
  await waitFor(() => expect(patterns()).toEqual(['LIDL', '^Miete']));
  expect(writes(call)).toEqual([['deleteRule', { id: 'rule-0002' }]]);
});

it('marks saved rules that are skipped', async () => {
  await loaded([rule('rule-0001', '(a)\\1', 0, { isRegex: true }), rule('rule-0002', 'ALDI', 1, { category: 'gone' })]);
  await waitFor(() => expect(items()[0]).toHaveTextContent('Skipped: not a supported regular expression'));
  expect(items()[1]).toHaveTextContent('Unknown category');
  expect(items()[1]).not.toHaveTextContent('Skipped');
});

it('says when there are none', async () => {
  open([]);
  expect(await screen.findByText('No rules yet.')).toBeInTheDocument();
});

it('says why the rules could not be loaded', async () => {
  open(RULES, { listRules: Infinity });
  expect(await screen.findByRole('alert')).toHaveTextContent('refused by the server');
});
