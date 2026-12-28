import type { ApiResult } from './types';

// `code` is one of the server's codes, or NETWORK (the request or its reply was lost).
// NETWORK and INTERNAL are safe to retry.
export class ApiError extends Error {
  code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ApiError';
    this.code = code;
  }
}

// Long enough for an Apps Script cold start plus the 30 s a write may wait for the lock. A write
// that times out may still have reached the server, so retries rely on idempotent ids.
const TIMEOUT_MS = 60_000;

function isEnvelope(value: unknown): value is ApiResult<unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const { ok, error } = value as { ok?: unknown; error?: { code?: unknown } };
  return ok === true || (ok === false && typeof error?.code === 'string');
}

export function createApiClient(opts: { url: string; getToken: () => string | null; fetchFn?: typeof fetch }) {
  // Wrapped, because the browser's fetch throws if it is called as a method of another object.
  const fetchFn: typeof fetch = opts.fetchFn ?? ((input, init) => fetch(input, init));

  async function call<T>(action: string, payload?: unknown): Promise<T> {
    // Built outside the try, so a bug here is not reported as a network failure.
    const body = JSON.stringify({ action, token: opts.getToken(), payload });

    // Not AbortSignal.timeout, which older iOS Safari lacks.
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);

    let response: Response;
    let text: string;
    try {
      response = await fetchFn(opts.url, {
        method: 'POST',
        // text/plain avoids a CORS preflight, which Apps Script cannot answer.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
        signal: abort.signal,
      });
      text = await response.text();
    } catch (cause) {
      throw new ApiError('NETWORK', 'Could not reach the server', { cause });
    } finally {
      clearTimeout(timer);
    }

    let result: unknown;
    try {
      result = JSON.parse(text);
    } catch {
      // Apps Script answers quota and script errors with an HTML page.
    }
    if (!response.ok || !isEnvelope(result)) {
      throw new ApiError('INTERNAL', `Unexpected server response (HTTP ${response.status})`);
    }

    if (!result.ok) throw new ApiError(result.error.code, result.error.message);
    return result.data as T;
  }

  return { call };
}
