import { ApiError, createApiClient } from './client';

const URL = 'https://script.google.com/macros/s/deployment-id/exec';

const reply = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

function setup(response: () => Promise<Response>, token: string | null = 'id-token') {
  const fetchFn = vi.fn<typeof fetch>(response);
  const client = createApiClient({ url: URL, getToken: () => token, fetchFn });
  return { fetchFn, client };
}

const failure = async (promise: Promise<unknown>): Promise<ApiError> => {
  const err = await promise.then(
    () => {
      throw new Error('expected the call to fail');
    },
    (reason: unknown) => reason,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
};

afterEach(() => vi.unstubAllGlobals());

describe('createApiClient request', () => {
  // text/plain keeps the request "simple", so the browser sends no preflight,
  // which Apps Script cannot answer.
  it('POSTs {action, token, payload} as text/plain JSON', async () => {
    const { fetchFn, client } = setup(async () => reply({ ok: true, data: null }));
    await client.call('addTransaction', { note: 'Café' });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(URL);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' });
    expect(JSON.parse(init?.body as string)).toEqual({
      action: 'addTransaction',
      token: 'id-token',
      payload: { note: 'Café' },
    });
  });

  it('reads the token at call time, not when the client is made', async () => {
    let token = 'first';
    const fetchFn = vi.fn<typeof fetch>(async () => reply({ ok: true, data: null }));
    const client = createApiClient({ url: URL, getToken: () => token, fetchFn });
    token = 'second';
    await client.call('getMe');
    expect(JSON.parse(fetchFn.mock.calls[0][1]?.body as string).token).toBe('second');
  });

  it('uses the global fetch by default', async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => reply({ ok: true, data: 1 }));
    vi.stubGlobal('fetch', fetchSpy);
    const client = createApiClient({ url: URL, getToken: () => 't' });
    await expect(client.call('getMe')).resolves.toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('createApiClient timeout', () => {
  afterEach(() => vi.useRealTimers());

  // Behaves like fetch on a stalled connection: nothing happens until the signal aborts.
  const stalled = (signal?: AbortSignal | null) =>
    new Promise<never>((_, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });

  it.each<[string, typeof fetch]>([
    ['sending the request', (_url, init) => stalled(init?.signal)],
    [
      'reading the reply',
      async (_url, init) => {
        const response = reply('');
        vi.spyOn(response, 'text').mockImplementation(() => stalled(init?.signal));
        return response;
      },
    ],
  ])('throws NETWORK after 60 s without an answer while %s', async (_, fetchFn) => {
    vi.useFakeTimers();
    const client = createApiClient({ url: URL, getToken: () => 't', fetchFn });
    let code: string | undefined;
    client.call('getMe').catch((err: ApiError) => {
      code = err.code;
    });

    await vi.advanceTimersByTimeAsync(59_999);
    expect(code).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(code).toBe('NETWORK');
  });

  it('leaves no timer running once a call has finished', async () => {
    vi.useFakeTimers();
    const { client } = setup(async () => reply({ ok: true, data: 1 }));
    await client.call('getMe');
    expect(vi.getTimerCount()).toBe(0);
  });
});

// A bug on this side must not look like a network failure, which would be retried forever.
describe('createApiClient local errors', () => {
  it('passes on a payload that cannot be turned into JSON, without sending', async () => {
    const { fetchFn, client } = setup(async () => reply({ ok: true, data: null }));
    await expect(client.call('addTransaction', { amountCents: 1n })).rejects.toThrow(TypeError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('passes on an error from getToken, without sending', async () => {
    const bug = new Error('token store broke');
    const fetchFn = vi.fn<typeof fetch>();
    const client = createApiClient({
      url: URL,
      getToken: () => {
        throw bug;
      },
      fetchFn,
    });
    await expect(client.call('getMe')).rejects.toBe(bug);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('createApiClient response', () => {
  it('returns data from an ok envelope', async () => {
    const { client } = setup(async () => reply({ ok: true, data: { email: 'owner@example.com' } }));
    await expect(client.call('getMe')).resolves.toEqual({ email: 'owner@example.com' });
  });

  it('throws ApiError with the server code and message', async () => {
    const { client } = setup(async () =>
      reply({ ok: false, error: { code: 'FORBIDDEN', message: 'This account is not authorised' } }),
    );
    const err = await failure(client.call('getMe'));
    expect(err.code).toBe('FORBIDDEN');
    expect(err.message).toBe('This account is not authorised');
  });

  // The offline queue retries NETWORK and INTERNAL, so the two must stay distinct from the rest.
  it('throws NETWORK when the request cannot be sent', async () => {
    const { client } = setup(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect((await failure(client.call('getMe'))).code).toBe('NETWORK');
  });

  // Offline, a wrong URL and a CORS refusal share the NETWORK code; the cause tells them apart.
  it('keeps the original error as the cause of NETWORK', async () => {
    const original = new TypeError('Failed to fetch');
    const { client } = setup(async () => {
      throw original;
    });
    expect((await failure(client.call('getMe'))).cause).toBe(original);
  });

  it('throws NETWORK when the connection drops while reading the response', async () => {
    const { client } = setup(async () => {
      const response = reply('');
      vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network error'));
      return response;
    });
    expect((await failure(client.call('getMe'))).code).toBe('NETWORK');
  });

  it.each([
    ['an HTML quota page', reply('<!DOCTYPE html><title>Error</title>')],
    ['an empty body', reply('')],
    ['HTTP 500, even with an ok envelope', reply({ ok: true, data: 1 }, 500)],
    ['HTTP 404', reply('Not found', 404)],
    ['JSON that is not an envelope', reply({ hello: 'world' })],
    ['JSON null', reply('null')],
    ['a failure without an error code', reply({ ok: false })],
  ])('throws INTERNAL for %s', async (_, response) => {
    const { client } = setup(async () => response);
    expect((await failure(client.call('getMe'))).code).toBe('INTERNAL');
  });
});
