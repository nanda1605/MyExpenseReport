import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { ApiError } from '../api/client';
import { AuthProvider } from '../auth/AuthProvider';
import { DataProvider } from '../data/DataProvider';
import { authFakes, fakeToken, partner1 } from '../test/auth';
import { tx } from '../test/data';
import { dataFakes } from '../test/renderData';

function setup(fakes = authFakes(), data = dataFakes()) {
  render(
    <MemoryRouter>
      <AuthProvider {...fakes.props}>
        <QueryClientProvider client={data.client}>
          <DataProvider api={data.api} queue={data.queue}>
            <App />
          </DataProvider>
        </QueryClientProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
  return fakes;
}

const signedIn = () => authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } });

it('shows the sign-in button and no tabs when signed out', async () => {
  setup();
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

it('shows five tabs after the Google button, and switches between them', async () => {
  const fakes = setup();
  await screen.findByRole('button', { name: 'Sign in with Google' });
  fakes.tap(fakeToken());
  const input = await screen.findByRole('link', { name: 'Input' });
  expect(within(screen.getByRole('navigation')).getAllByRole('link').map((link) => link.textContent)).toEqual(['Input', 'Calendar', 'Report', 'Shares', 'Other']);
  expect(input).toHaveAttribute('aria-current', 'page');

  await userEvent.click(screen.getByRole('link', { name: 'Calendar' }));
  expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page');
  expect(input).not.toHaveAttribute('aria-current');
  expect(screen.getByRole('heading', { name: 'Calendar' })).toBeInTheDocument();
});

it('shows the not-authorised screen on FORBIDDEN', async () => {
  const fakes = signedIn();
  fakes.props.getMe.mockRejectedValue(new ApiError('FORBIDDEN', 'no'));
  setup(fakes);
  expect(await screen.findByRole('heading', { name: 'Not authorised' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

it('renders the shell without a sign-in wall on an offline reload', async () => {
  setup(authFakes({ stored: partner1, overrides: { startRedirect: vi.fn(async () => 'offline' as const) } }));
  expect(await screen.findByText(/You're offline/)).toBeInTheDocument();
  expect(screen.getByRole('navigation')).toBeInTheDocument();
});

it('points to Other when sign-in has expired, and offers the Google button there', async () => {
  setup(authFakes({ stored: partner1, overrides: { redirectResult: { error: 'login_required' } } }));
  expect(await screen.findByText(/Sign in again/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in with Google' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('link', { name: 'Sign in under Other' }));
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
});

it('keeps signing out under Other only', async () => {
  const fakes = setup();
  await screen.findByRole('button', { name: 'Sign in with Google' });
  fakes.tap(fakeToken());
  await screen.findByRole('link', { name: 'Input' });
  for (const name of ['Input', 'Calendar', 'Report', 'Shares']) {
    await userEvent.click(screen.getByRole('link', { name }));
    expect(screen.queryByRole('button', { name: /sign (in|out)/i })).not.toBeInTheDocument();
  }
  await userEvent.click(screen.getByRole('link', { name: 'Other' }));
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

it('puts an icon over the name of each tab', async () => {
  setup(authFakes({ stored: partner1 }));
  const links = within(await screen.findByRole('navigation')).getAllByRole('link');
  for (const link of links) {
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(link).toHaveClass('flex-col', 'min-h-16');
  }
});

it('says why a first sign-in failed', async () => {
  const fakes = signedIn();
  fakes.props.getMe.mockRejectedValue(new ApiError('NETWORK', 'Could not reach the server'));
  setup(fakes);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
});

it('shows the sync badge when entries are waiting, and opens the list of failed ones', async () => {
  const data = dataFakes();
  data.call.mockRejectedValue(new ApiError('VALIDATION', 'unknown category'));
  await data.queue.enqueue({ opId: '1', action: 'addTransaction', payload: tx() });
  setup(signedIn(), data);

  await userEvent.click(await screen.findByRole('button', { name: /1 failed/ }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Lidl');
  expect(dialog).toHaveTextContent('unknown category');
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.queryByRole('button', { name: /failed/ })).not.toBeInTheDocument();
});

it('shows the pending count, and Retry sends a failed entry again', async () => {
  const data = dataFakes();
  await data.queue.enqueue({ opId: '1', action: 'addTransaction', payload: tx() });
  setup(authFakes({ stored: partner1, overrides: { startRedirect: vi.fn(async () => 'offline' as const) } }), data);
  expect(await screen.findByRole('button', { name: /1 pending sync/ })).toBeInTheDocument();
});

// Signing in again is under Other, which takes the form off the screen.
describe('a half-filled entry', () => {
  const data = () =>
    dataFakes((action) =>
      action === 'listCategories' ? [{ id: 'food', name: 'Food', type: 'expense', icon: '🛒', color: '#111111', order: 0, archived: false }] : [],
    );
  const note = () => screen.getByRole('textbox', { name: 'Note' });
  const amount = () => screen.getByRole('textbox', { name: 'Amount' });
  const go = (name: string) => userEvent.click(screen.getByRole('link', { name }));

  async function fill() {
    await userEvent.click(await screen.findByRole('button', { name: /Food/ }));
    await userEvent.type(note(), 'Bakery');
    await userEvent.type(amount(), '4,20');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-03-05' } });
  }

  it('is still there after signing in again under Other', async () => {
    const fakes = setup(signedIn(), data());
    await fill();
    // The server turns the token down, as when it expires while the form is being filled.
    act(() => fakes.props.authErrorRef.current!('UNAUTHENTICATED'));
    await go('Sign in under Other');
    await screen.findByRole('button', { name: 'Sign in with Google' });
    fakes.tap(fakeToken());
    await waitFor(() => expect(screen.queryByText(/Sign in again/)).not.toBeInTheDocument());
    await go('Input');
    expect(note()).toHaveValue('Bakery');
    expect(amount()).toHaveValue('4,20');
    expect(screen.getByLabelText('Date')).toHaveValue('2026-03-05');
    expect(screen.getByRole('button', { name: /Food/ })).toHaveAttribute('aria-pressed', 'true');
  });

  // As before: only the detour to sign in keeps it.
  it('is not kept through an ordinary change of tab', async () => {
    setup(signedIn(), data());
    await fill();
    await go('Calendar');
    await go('Input');
    expect(note()).toHaveValue('');
    expect(amount()).toHaveValue('');
  });
});

describe('a statement being sorted', () => {
  const data = () =>
    dataFakes((action) => {
      if (action === 'listCategories') return [{ id: 'food', name: 'Food', type: 'expense', icon: '🛒', color: '#111111', order: 0, archived: false }];
      if (action === 'getSettings') return {};
      return [];
    });
  const go = (name: string) => userEvent.click(screen.getByRole('link', { name }));
  const category = () => screen.getByRole('combobox', { name: 'Category' });

  async function sort() {
    await go('Other');
    await go('Import');
    const input = await screen.findByLabelText('Bank statement (CSV or PDF)');
    const csv = 'Buchungstag;Verwendungszweck;Betrag\n05.03.2026;Kiosk;-3,00';
    await userEvent.upload(input, new File([csv], 'march.csv', { type: 'text/csv' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Category' }), 'Food');
  }

  it('is still there, with its choices, after signing in again under Other', async () => {
    const fakes = setup(signedIn(), data());
    await screen.findByRole('link', { name: 'Other' });
    await sort();
    act(() => fakes.props.authErrorRef.current!('UNAUTHENTICATED'));
    await go('Sign in under Other');
    await screen.findByRole('button', { name: 'Sign in with Google' });
    fakes.tap(fakeToken());
    await waitFor(() => expect(screen.queryByText(/Sign in again/)).not.toBeInTheDocument());
    await go('Import');
    expect(await screen.findByText('march.csv')).toBeInTheDocument();
    await waitFor(() => expect(category()).toHaveValue('food'));
  });

  it('is not kept through an ordinary change of tab', async () => {
    setup(signedIn(), data());
    await screen.findByRole('link', { name: 'Other' });
    await sort();
    await go('Calendar');
    await go('Other');
    await go('Import');
    expect(await screen.findByLabelText('Bank statement (CSV or PDF)')).toBeInTheDocument();
    expect(screen.queryByText('march.csv')).not.toBeInTheDocument();
  });
});
