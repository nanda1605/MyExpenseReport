import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChartBoundary } from './ChartBoundary';

const Broken = (): never => {
  throw new Error('Failed to fetch dynamically imported module');
};

function goOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => void window.dispatchEvent(new Event(online ? 'online' : 'offline')));
}

// React reports the caught error on the console; that is expected here.
beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

const fail = (reload = vi.fn()) => {
  render(
    <ChartBoundary reload={reload}>
      <Broken />
    </ChartBoundary>,
  );
  return reload;
};

it('offers a reload when the chart could not be loaded', async () => {
  const reload = fail();
  expect(screen.getByText('The chart could not be loaded.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(reload).toHaveBeenCalledOnce();
});

// Without a connection a reload would replace the app with the browser's error page.
it('offers it only with a connection', () => {
  goOnline(false);
  fail();
  expect(screen.getByRole('button', { name: 'Reload when online' })).toBeDisabled();
  goOnline(true);
  expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled();
});
