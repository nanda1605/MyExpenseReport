// Google ID token verification. Pure: fetch, cache, hashing and the clock are injected.
// An error with code 'UNAVAILABLE' means the check could not be made, so the client should retry.
// Any other error rejects the token.
//
// tokeninfo is documented by Google as a debugging endpoint. That is acceptable for two users;
// if usage grows, verify the JWT signature against Google's JWKS instead.
const Auth = (() => {
  const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
  const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
  const CACHE_SECONDS = 300;
  const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function unavailable(message) {
    return Object.assign(new Error(message), { code: 'UNAVAILABLE' });
  }

  // One character per byte. Non-ASCII text comes out garbled, which is fine: only aud and exp are read.
  function decodeBase64Url(text) {
    let bits = 0;
    let buffer = 0;
    let out = '';
    for (const char of text) {
      const value = BASE64URL.indexOf(char);
      if (value < 0) throw new Error('Token is not a JWT');
      buffer = ((buffer << 6) | value) & 0xffffff;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out += String.fromCharCode((buffer >> bits) & 0xff);
      }
    }
    return out;
  }

  // Turns away junk before it costs a fetch, so it cannot use up the daily UrlFetch quota.
  // Nothing here is trusted: a forged token passes and is then rejected by Google.
  function precheck(token, clientId, nowSec) {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Token is not a JWT');
    const payload = JSON.parse(decodeBase64Url(parts[1])) || {};
    if (payload.aud !== clientId) throw new Error('Token was issued for another application');
    if (!(Number(payload.exp) > nowSec)) throw new Error('Token has expired');
  }

  function askGoogle(token, fetchFn) {
    let response;
    try {
      response = fetchFn(TOKENINFO_URL, { id_token: token });
    } catch (err) {
      // The token is stripped in case the failure quotes the request.
      throw unavailable(`tokeninfo request failed: ${String(err && err.message).split(token).join('[token]')}`);
    }
    // 400 and 401 are Google's verdict on the token. Other failures say nothing about it.
    if (response.status === 400 || response.status === 401) throw new Error('Google rejected the token');
    if (response.status !== 200) throw unavailable(`tokeninfo returned HTTP ${response.status}`);

    let claims = null;
    try {
      claims = JSON.parse(response.body);
    } catch (_) {
      // Handled below: an unreadable answer is the same as no answer.
    }
    if (!claims) throw unavailable('tokeninfo returned an unreadable response');
    return claims;
  }

  // Asks Google about the token and checks every claim. fetchFn(url, form) -> {status, body}.
  function inspect(token, clientId, fetchFn, nowSec) {
    // Without this, a token with no `aud` would match an unset client id.
    if (!clientId) throw new Error('CLIENT_ID is not configured');

    precheck(token, clientId, nowSec);
    const claims = askGoogle(token, fetchFn);
    const exp = Number(claims.exp);
    if (claims.aud !== clientId) throw new Error('Token was issued for another application');
    if (!ISSUERS.includes(claims.iss)) throw new Error('Token has an unknown issuer');
    if (!(exp > nowSec)) throw new Error('Token has expired');
    if (claims.email_verified !== 'true' || !claims.email) throw new Error('Token has no verified email');

    return { email: claims.email, name: claims.name || '', exp };
  }

  function verifyIdToken(token, clientId, fetchFn, nowSec) {
    const { email, name } = inspect(token, clientId, fetchFn, nowSec);
    return { email, name };
  }

  // -> verifyToken(token) that remembers successful checks, so most requests skip the round trip.
  // cache: {get(key) -> string|null, put(key, value, ttlSeconds)}. hashFn keeps tokens out of the keys.
  // A failing cache only costs a round trip, so it is logged and otherwise ignored.
  function makeVerifier({ clientId, fetchFn, cache, hashFn, nowFn, logError = () => {} }) {
    const tryCache = (operation) => {
      try {
        return operation();
      } catch (err) {
        logError(`Token cache failed: ${err && err.message}`);
        return null;
      }
    };

    return (token) => {
      // The client id is part of the key, so changing it drops every cached identity at once.
      const key = `idtoken:${hashFn(`${clientId}:${token}`)}`;
      const now = nowFn();

      const hit = clientId ? tryCache(() => cache.get(key)) : null;
      if (hit) {
        const { email, name, exp } = JSON.parse(hit);
        // The cache may evict late, so expiry is checked again.
        if (!(exp > now)) throw new Error('Token has expired');
        return { email, name };
      }

      const { email, name, exp } = inspect(token, clientId, fetchFn, now);
      tryCache(() => cache.put(key, JSON.stringify({ email, name, exp }), Math.min(CACHE_SECONDS, exp - now)));
      return { email, name };
    };
  }

  return { verifyIdToken, makeVerifier };
})();

if (typeof module !== 'undefined') module.exports = { Auth };
