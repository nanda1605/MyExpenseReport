import { vi } from 'vitest';
import { createGoogleIdentity } from './google';

afterEach(() => {
  delete window.google;
  vi.restoreAllMocks();
});

it('reports the click that opens the popup, and the credential it returns', async () => {
  const id = { initialize: vi.fn(), renderButton: vi.fn(), disableAutoSelect: vi.fn() };
  // Stands for Google's script loading.
  vi.spyOn(document.head, 'append').mockImplementation((script) => {
    window.google = { accounts: { id } };
    (script as HTMLScriptElement).onload!(new Event('load'));
  });
  const onCredential = vi.fn();
  const onClick = vi.fn();

  await createGoogleIdentity('client').renderButton(document.createElement('div'), onCredential, onClick);
  id.renderButton.mock.calls[0][1].click_listener();
  expect(onClick).toHaveBeenCalledTimes(1);
  id.initialize.mock.calls[0][0].callback({ credential: 'token' });
  expect(onCredential).toHaveBeenCalledWith('token');
});
