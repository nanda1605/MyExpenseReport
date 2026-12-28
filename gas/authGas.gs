// Apps Script bindings for Auth: Script Properties, CacheService, UrlFetchApp and Utilities.
const AuthGas = {
  // The dependencies Auth.makeVerifier needs. Call per request, never at load time.
  // A service failing here means sign-in cannot be checked, not that the token is bad.
  bindings() {
    try {
      return AuthGas.connect_();
    } catch (err) {
      throw Object.assign(new Error(`Sign-in services failed: ${err && err.message}`), { code: 'UNAVAILABLE' });
    }
  },

  connect_() {
    const clientId = PropertiesService.getScriptProperties().getProperty('CLIENT_ID');
    if (!clientId) console.error('Script property CLIENT_ID is not set; every sign-in will be rejected');
    const cache = CacheService.getScriptCache();

    return {
      clientId,
      cache: {
        get: (key) => cache.get(key),
        put: (key, value, ttlSeconds) => cache.put(key, value, ttlSeconds),
      },
      // muteHttpExceptions: an error status is an answer to check, not an exception.
      fetchFn: (url, form) => {
        const response = UrlFetchApp.fetch(url, { method: 'post', payload: form, muteHttpExceptions: true });
        return { status: response.getResponseCode(), body: response.getContentText() };
      },
      hashFn: (text) => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text)),
      nowFn: () => Math.floor(Date.now() / 1000),
      logError: (message) => console.error(message),
    };
  },
};
