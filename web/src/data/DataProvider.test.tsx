import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '../api/client';
import { AuthProvider } from '../auth/AuthProvider';
import { authFakes, fakeToken, partner1 } from '../test/auth';
import { memoryStore, tx } from '../test/data';
import { dataFakes, renderData } from '../test/renderData';
import { DataProvider } from './DataProvider';
import { createOfflineQueue } from './offlineQueue';
import { onSentToCache } from './queryClient';
import { useMonthTransactions } from './useTransactions';

function March() {
  const march = useMonthTransactions('2026-03');
  return <p data-testid="notes">{march.data?.map((t) => t.note).join(',')}</p>;
}

it.each(['offline', 'expired', 'checking'] as const)(
  "never shows another account's cached data while %s",
  async (status) => {
    const store = memoryStore();
    await store.set('owner', 'someone@example.com');
    const fakes = dataFakes();
    fakes.queue = createOfflineQueue(store, fakes.api, { onSent: onSentToCache(fakes.client) });
    fakes.client.setQueryData(['transactions', '2026-03-01', '2026-03-31'], [tx({ note: 'Secret' })]);
    const shown: string[] = [];
    const observer = new MutationObserver(() => shown.push(document.body.textContent ?? ''));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });

    renderData(<March />, fakes, { status, token: null });
    await waitFor(() => expect(screen.getByTestId('notes')).toBeInTheDocument());
    observer.disconnect();

    expect(shown.join()).not.toContain('Secret');
    expect(await store.get('owner')).toBe(partner1.email);
  },
);

it('does not spin when a backed-off write meets a network failure', async () => {
  const store = memoryStore();
  await store.set('queue', [
    { opId: '1', action: 'addTransaction', payload: tx(), attempts: 1, status: 'pending', nextAttemptAt: 0 },
  ]);
  const fakes = dataFakes();
  fakes.queue = createOfflineQueue(store, fakes.api);
  fakes.call.mockRejectedValue(new ApiError('NETWORK', 'down'));
  renderData(<p />, fakes);

  // Not inside act(), which would hold back the re-renders that drive the loop.
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(fakes.call.mock.calls.length).toBeLessThanOrEqual(2);
});

it("keeps another tab's unsynced writes when this tab's sign-in answers late", async () => {
  const auth = authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } });
  let answer!: (user: typeof partner1) => void;
  auth.props.getMe.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const store = memoryStore();
  const fakes = dataFakes();
  const here = createOfflineQueue(store, fakes.api);
  render(
    <AuthProvider {...auth.props}>
      <QueryClientProvider client={fakes.client}>
        <DataProvider api={fakes.api} queue={here}>
          <p />
        </DataProvider>
      </QueryClientProvider>
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.props.getMe).toHaveBeenCalled());

  const partner = 'partner@example.com';
  const elsewhere = createOfflineQueue(store, fakes.api);
  await auth.props.store.begin(partner);
  await elsewhere.claim(partner);
  await elsewhere.enqueue({ opId: '1', action: 'addTransaction', payload: tx() });
  await act(async () => answer(partner1));

  expect(await store.get('owner')).toBe(partner);
  expect(await elsewhere.pendingCount()).toBe(1);
});
