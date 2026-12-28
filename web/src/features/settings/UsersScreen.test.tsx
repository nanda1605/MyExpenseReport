import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Auth } from '../../auth/useAuth';
import type { AppUser } from '../../domain/types';
import { partner1 } from '../../test/auth';
import { dataFakes, renderData } from '../../test/renderData';

const person = (email: string, displayName: string, change: Partial<AppUser> = {}): AppUser => ({
  email,
  displayName,
  role: 'member',
  color: '#0f766e',
  active: true,
  ...change,
});

// Set by a test to have another owner take this one's role away.
let demoted = false;
beforeEach(() => (demoted = false));

function server(saving: () => unknown = () => undefined) {
  let users = [person('Partner1@example.com', 'Partner 1', { role: 'owner' }), person('old@example.com', 'Old', { active: false })];
  return dataFakes(async (action, payload: never) => {
    if (action === 'listAllUsers') return demoted ? null : users.map((u) => ({ ...u }));
    if (action !== 'saveUser' && action !== 'addUser') return [];
    await saving();
    if (demoted) throw new ApiError('FORBIDDEN', 'Only the owner can manage users');
    const patch = payload as Partial<AppUser> & { email: string };
    const current = users.find((u) => u.email.toLowerCase() === patch.email.toLowerCase());
    if (action === 'addUser' && current) throw new ApiError('VALIDATION', 'this email is already in the list');
    if (current?.role === 'owner' && patch.active === false) {
      throw new ApiError('VALIDATION', 'there must be at least one active owner');
    }
    const next = { ...(current ?? person(patch.email, '')), ...patch, email: current?.email ?? patch.email };
    users = current ? users.map((u) => (u === current ? next : u)) : [...users, next];
    return next;
  });
}

function open(fakes = server(), { path = '/other/users', auth = {} as Partial<Auth> } = {}) {
  return renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
    auth,
  );
}

const rows = () => within(screen.getByRole('list', { name: 'Users' })).getAllByRole('listitem');
const row = (name: string) => rows().find((item) => within(item).queryByText(name))!;
const loaded = () => screen.findByRole('list', { name: 'Users' });
const name = () => screen.getByRole('textbox', { name: 'Name' });
const email = () => screen.getByRole('textbox', { name: 'Email' });
const add = () => screen.getByRole('button', { name: 'Add user' });
const sent = (call: ReturnType<typeof dataFakes>['call'], wanted: string) =>
  call.mock.calls.filter(([action]) => action === wanted).map(([, payload]) => payload);

async function fill(who: string, address: string) {
  await loaded();
  await userEvent.type(name(), who);
  await userEvent.type(email(), address);
  await userEvent.click(add());
}

it('shows every user with their email, role and state', async () => {
  open();
  await loaded();
  expect(row('Partner 1')).toHaveTextContent('Partner1@example.com');
  expect(row('Partner 1')).toHaveTextContent('Owner');
  expect(row('Old')).toHaveTextContent('Member · Inactive');
});

it('adds a user, with the email lower-cased, and lists them', async () => {
  const { call } = open();
  await fill(' Partner 2 ', ' Partner2@Example.COM ');
  await waitFor(() => expect(row('Partner 2')).toHaveTextContent('partner2@example.com'));
  expect(sent(call, 'addUser')).toEqual([{ email: 'partner2@example.com', displayName: 'Partner 2', color: '#0f766e' }]);
  expect(name()).toHaveValue('');
  expect(email()).toHaveValue('');
});

it.each([
  ['partner2', 'valid email'],
  ['partner2@example', 'valid email'],
  ['PARTNER1@example.com', 'already in the list'],
  ['old@example.com', 'already in the list'],
])('does not add "%s"', async (address, reason) => {
  const { call } = open();
  await fill('Partner 2', address);
  expect(screen.getByRole('alert')).toHaveTextContent(reason);
  expect(sent(call, 'addUser')).toEqual([]);
  expect(email()).toHaveValue(address);
});

it('deactivates and reactivates, sending only that', async () => {
  const { call } = open();
  await loaded();
  await userEvent.click(screen.getByRole('button', { name: 'Reactivate Old' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Deactivate Old' }));
  expect(await screen.findByRole('button', { name: 'Reactivate Old' })).toBeInTheDocument();
  expect(sent(call, 'saveUser')).toEqual([
    { email: 'old@example.com', active: true },
    { email: 'old@example.com', active: false },
  ]);
});

it('shows why the server refused to remove the last owner', async () => {
  open();
  await loaded();
  await userEvent.click(screen.getByRole('button', { name: 'Deactivate Partner 1' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('at least one active owner');
  expect(screen.getByRole('button', { name: 'Deactivate Partner 1' })).toBeEnabled();
});

it('sends one change at a time, also after leaving and coming back', async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const { call } = open(server(() => answered));
  await fill('Partner 2', 'partner2@example.com');
  await userEvent.click(screen.getByRole('link', { name: 'Other' }));
  await userEvent.click(screen.getByRole('link', { name: 'Users' }));
  expect(screen.getByRole('button', { name: 'Reactivate Old' })).toBeDisabled();
  expect(add()).toBeDisabled();
  await act(async () => answer());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reactivate Old' })).toBeEnabled());
  expect(sent(call, 'addUser')).toHaveLength(1);
});

it('keeps what was typed when adding fails', async () => {
  open(
    server(() => {
      throw new ApiError('NETWORK', 'Could not reach the server');
    }),
  );
  await fill('Partner 2', 'partner2@example.com');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
  expect(name()).toHaveValue('Partner 2');
  expect(email()).toHaveValue('partner2@example.com');
});

it('cannot change anything without a connection', async () => {
  const fakes = server();
  fakes.client.setQueryData(['users'], [person('old@example.com', 'Old', { active: false })]);
  open(fakes, { auth: { status: 'offline' } });
  await loaded();
  expect(screen.getByRole('button', { name: 'Reactivate Old' })).toBeDisabled();
  expect(add()).toBeDisabled();
  expect(screen.getByText('Connect to change the users.')).toBeInTheDocument();
});

it('is closed to a member, and asks the server for nothing', async () => {
  const user = { ...partner1, role: 'member' };
  const { call } = open(server(), { auth: { user } });
  expect(await screen.findByText(/Not authorised/)).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(sent(call, 'listAllUsers')).toEqual([]);
  await userEvent.click(screen.getByRole('link', { name: 'Other' }));
  expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
});

it('does not overwrite someone another owner added after the list was loaded', async () => {
  const fakes = server();
  open(fakes);
  await loaded();
  await fakes.api.call('addUser', { email: 'partner2@example.com', displayName: 'Partner 2', color: '#1d4ed8' });
  await fill('Someone else', 'partner2@example.com');
  expect(await screen.findByRole('alert')).toHaveTextContent('already in the list');
  await waitFor(() => expect(row('Partner 2')).toBeDefined());
  expect(screen.queryByText('Someone else')).not.toBeInTheDocument();
});

it('closes, with nothing shown as inactive, when the server no longer sees an owner', async () => {
  demoted = true;
  open();
  expect(await screen.findByText(/Not authorised/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /activate/ })).not.toBeInTheDocument();
});

it.each(['Deactivate Partner 1', 'Add user'])('closes only this screen when "%s" finds the owner demoted', async (name) => {
  const fakes = server();
  open(fakes);
  await loaded();
  demoted = true;
  if (name === 'Add user') await fill('Partner 2', 'partner2@example.com');
  else await userEvent.click(screen.getByRole('button', { name }));
  expect(await screen.findByText(/Not authorised/)).toBeInTheDocument();
  // The account may still use the app.
  expect(fakes.onAuthError).not.toHaveBeenCalled();
});
