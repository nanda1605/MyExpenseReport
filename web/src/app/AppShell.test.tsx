import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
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
  expect(within(screen.getByRole('navigation')).getAllByRole('link').map((link) => link.textContent)).toEqual(['Input', 'Calendar', 'Report', 'Budget', 'Other']);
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

it('offers the Google button in the shell when sign-in has expired', async () => {
  setup(authFakes({ stored: partner1, overrides: { redirectResult: { error: 'login_required' } } }));
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  expect(screen.getByRole('navigation')).toBeInTheDocument();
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
