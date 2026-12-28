export interface TokenClaims {
  email?: string;
  exp?: number;
  aud?: string;
  nonce?: string;
}

// Reads a Google ID token without checking its signature. For client decisions only (whose token,
// when it expires): the server verifies every token it is sent.
export function decodeClaims(token: string): TokenClaims | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof claims === 'object' && claims !== null ? claims : null;
  } catch {
    return null;
  }
}
