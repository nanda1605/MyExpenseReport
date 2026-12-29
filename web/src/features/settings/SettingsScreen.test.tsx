import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api/client';
import type { Auth } from '../../auth/useAuth';
import { useBalanceBefore } from '../../data/useTransactions';
import type { Settings } from '../../domain/types';
import { partner1 } from '../../test/auth';
import { dataFakes, renderData } from '../../test/renderData';
import { SettingsScreen } from './SettingsScreen';

const stored: Settings = { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 123456 };

function server(refuse?: ApiError) {
  let settings = stored;
  return dataFakes((action, payload) => {
    if (action === 'getSettings') return settings;
    if (action === 'getBalanceBefore') return { cents: settings.openingBalanceCents };
    if (action === 'saveSettings') {
      if (refuse) throw refuse;
      return (settings = { ...settings, ...(payload as Partial<Settings>) });
    }
    return [];
  });
}

const Balance = () => <p data-testid="balance">{useBalanceBefore('2026-03-01').data}</p>;

function open(fakes = server(), auth: Partial<Auth> = {}) {
  return renderData(
    <>
      <SettingsScreen />
      <Balance />
    </>,
    fakes,
    auth,
  );
}

const field = () => screen.findByRole('textbox', { name: /Opening balance/ });
const save = () => screen.getByRole('button', { name: 'Save' });
const saves = (call: ReturnType<typeof dataFakes>['call']) => call.mock.calls.filter(([action]) => action === 'saveSettings');

async function type(value: string) {
  const input = await field();
  await userEvent.clear(input);
  if (value) await userEvent.type(input, value);
}

it('shows the stored settings in German format', async () => {
  open();
  expect(await field()).toHaveValue('1.234,56');
  expect(screen.getByText('EUR')).toBeInTheDocument();
  expect(screen.getByText('de-DE')).toBeInTheDocument();
  expect(screen.getByText('Monday')).toBeInTheDocument();
});

it('saves the opening balance in cents and reloads the previous balance', async () => {
  const { call } = open();
  await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('123456'));
  await type('-2.000,5');
  await userEvent.click(save());
  await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('-200050'));
  expect(saves(call)).toEqual([['saveSettings', { openingBalanceCents: -200050 }]]);
  expect(await field()).toHaveValue('-2.000,50');
  expect(screen.getByRole('status')).toHaveTextContent('Saved');
});

it.each(['', '12,345', '1,234.56', 'abc'])('does not send "%s"', async (value) => {
  const { call } = open();
  await type(value);
  await userEvent.click(save());
  expect(screen.getByRole('alert')).toHaveTextContent('like 1.234,56');
  expect(saves(call)).toEqual([]);
});

it('says why a save failed and keeps what was typed', async () => {
  open(server(new ApiError('VALIDATION', 'opening balance must be whole cents')));
  await type('5');
  await userEvent.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent('opening balance must be whole cents');
  expect(await field()).toHaveValue('5');
});

it('does not let a member change the opening balance', async () => {
  open(server(), { user: { ...partner1, role: 'member' } });
  expect(await field()).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  expect(screen.getByText('Only the owner can change these settings.')).toBeInTheDocument();
});

it('cannot save without a connection', async () => {
  const fakes = server();
  fakes.client.setQueryData(['settings'], stored);
  open(fakes, { status: 'offline' });
  expect(await field()).toHaveValue('1.234,56');
  expect(save()).toBeDisabled();
  expect(screen.getByText('Connect to save changes.')).toBeInTheDocument();
});

it('says so when the settings were never loaded on this device', async () => {
  open(server(), { status: 'offline' });
  expect(await screen.findByText('Connect to load the settings.')).toBeInTheDocument();
});

// A server whose first save is not answered until `answer` is called.
function slowServer() {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const fakes = dataFakes(async (action, payload) => {
    if (action !== 'saveSettings') return action === 'getSettings' ? stored : [];
    await answered;
    return { ...stored, ...(payload as Partial<Settings>) };
  });
  return { fakes, answer: () => act(async () => answer()) };
}

it('sends no second balance while the first save is unanswered', async () => {
  const { fakes, answer } = slowServer();
  open(fakes);
  await type('5');
  await userEvent.click(save());
  await userEvent.type(await field(), '0{Enter}');
  await userEvent.click(save());
  expect(save()).toBeDisabled();
  expect(await field()).toHaveValue('5');
  expect(saves(fakes.call)).toHaveLength(1);

  await answer();
  await waitFor(() => expect(save()).toBeEnabled());
  await type('50');
  await userEvent.click(save());
  await waitFor(() => expect(saves(fakes.call)).toHaveLength(2));
});

it('stays busy when the screen is left and opened again during a save', async () => {
  const { fakes, answer } = slowServer();
  const { view } = open(fakes);
  await type('5');
  await userEvent.click(save());
  view.unmount();

  open(fakes);
  await userEvent.type(await field(), '0{Enter}');
  expect(save()).toBeDisabled();
  expect(saves(fakes.call)).toHaveLength(1);

  await answer();
  await waitFor(() => expect(save()).toBeEnabled());
});

it('switches the theme at once, also before the settings have loaded', async () => {
  open(server(), { status: 'expired' });
  expect(await screen.findByRole('radio', { name: 'System' })).toBeChecked();
  await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
  expect(document.documentElement).toHaveClass('dark');
  expect(localStorage.getItem('theme')).toBe('dark');
  await userEvent.click(screen.getByRole('radio', { name: 'Light' }));
  expect(document.documentElement).not.toHaveClass('dark');
  localStorage.clear();
});
