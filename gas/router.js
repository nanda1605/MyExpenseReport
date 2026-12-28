// Request routing and the {ok, data | error} response envelope. Pure: no Apps Script services.
const Router = (() => {
  // The only codes a handler may send to the client, by throwing {code, message}
  // (Router.errors builds them). Anything else thrown becomes INTERNAL.
  const HANDLER_CODES = ['VALIDATION', 'FORBIDDEN', 'NOT_FOUND'];

  function typedError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  const errors = {
    validation: (message) => typedError('VALIDATION', message),
    forbidden: (message) => typedError('FORBIDDEN', message),
    notFound: (message) => typedError('NOT_FOUND', message),
  };

  function ok(data) {
    return { ok: true, data: data === undefined ? null : data };
  }

  function fail(code, message) {
    return { ok: false, error: { code, message } };
  }

  function internal(deps, err) {
    if (deps && typeof deps.logError === 'function') deps.logError(err);
    return fail('INTERNAL', 'Internal error');
  }

  function isTyped(err) {
    return (
      typeof err === 'object' && err !== null && HANDLER_CODES.includes(err.code) && typeof err.message === 'string'
    );
  }

  // text -> {action, token, payload}; throws a VALIDATION error. doPost turns that into fail().
  function parseRequest(text) {
    let request;
    try {
      request = JSON.parse(text);
    } catch (_) {
      throw errors.validation('Request body is not valid JSON');
    }
    if (typeof request !== 'object' || request === null || Array.isArray(request)) {
      throw errors.validation('Request body must be a JSON object');
    }
    if (typeof request.action !== 'string' || request.action === '') {
      throw errors.validation('Request needs an action');
    }
    return { action: request.action, token: request.token, payload: request.payload };
  }

  // Order matters: authenticate, then authorise, then look up the action. Callers without a
  // valid token or a Users row therefore learn nothing about which actions exist.
  function route(request, handlers, deps) {
    const { action, token, payload } = request;
    if (typeof token !== 'string' || token === '') return fail('UNAUTHENTICATED', 'Sign-in required');

    let identity;
    try {
      identity = deps.verifyToken(token);
    } catch (err) {
      // UNAVAILABLE: the token could not be checked. Retryable, so it must not sign the user out.
      if (err && err.code === 'UNAVAILABLE') return internal(deps, err);
      return fail('UNAUTHENTICATED', 'Sign-in required');
    }
    if (!identity || typeof identity.email !== 'string' || identity.email === '') {
      return fail('UNAUTHENTICATED', 'Sign-in required');
    }

    let user;
    try {
      user = deps.getUser(identity.email);
    } catch (err) {
      return internal(deps, err);
    }
    if (!user || user.active !== true) return fail('FORBIDDEN', 'This account is not authorised');

    // Own properties only, so "constructor" or "__proto__" never reach Object.prototype.
    const handler = Object.prototype.hasOwnProperty.call(handlers, action) ? handlers[action] : undefined;
    if (typeof handler !== 'function') return fail('UNKNOWN_ACTION', `Unknown action: ${action}`);

    try {
      return ok(handler(payload, { user }));
    } catch (err) {
      return isTyped(err) ? fail(err.code, err.message) : internal(deps, err);
    }
  }

  return { ok, fail, route, parseRequest, errors, isTyped };
})();

if (typeof module !== 'undefined') module.exports = { Router };
