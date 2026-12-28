// The envelope every Apps Script response uses (gas/router.js).
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
