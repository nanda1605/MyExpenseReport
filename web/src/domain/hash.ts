// The dedupe hash. gas/hash.js is the same algorithm for the server; change both together and
// check them against shared/hash-vectors.json. Stored in the Sheet, so changing it orphans old rows.

// So that a typed note matches the same booking in a CSV or PDF statement:
// - curly and accent-key apostrophes become ' (before NFKD, which would split the accent key)
// - NFKD folds ligatures and full-width letters; invisible characters (soft hyphen, zero-width
//   space) are removed
// - ß, ł, ø and đ, which NFKD leaves whole, are written out as statements often do
// - accents are dropped from Latin letters only: elsewhere the same marks make different letters
//   (Cyrillic й and и)
const PLAIN_LETTERS: Record<string, string> = { ß: 'ss', ł: 'l', ø: 'o', đ: 'd' };
const normalise = (note: string) =>
  note
    .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
    .normalize('NFKD')
    .replace(/\p{Cf}/gu, '')
    .toLowerCase()
    .replace(/[ßłøđ]/g, (letter) => PLAIN_LETTERS[letter])
    .replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();

// cyrb53: a 53-bit, synchronous string hash. 32 bits would collide too often at ~50k rows.
function cyrb53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function txHash(date: string, amountCents: number, note: string): string {
  return cyrb53(`${date}|${amountCents}|${normalise(note)}`).toString(16).padStart(14, '0');
}
