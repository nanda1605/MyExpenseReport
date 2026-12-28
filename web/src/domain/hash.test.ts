import vectors from '../../../shared/hash-vectors.json';
import { txHash } from './hash';

type Input = [date: string, cents: number, note: string];

// gas/hash.test.js checks the same file, so the two implementations cannot drift.
describe('txHash shared vectors', () => {
  it.each(vectors.map((v) => ({ input: v.in as Input, out: v.out })))('hashes $input', ({ input, out }) => {
    expect(txHash(...input)).toBe(out);
  });
});

describe('txHash', () => {
  const base = txHash('2026-03-01', 1234, 'lidl berlin');

  it.each(['LIDL Berlin', '  lidl \t berlin\n', 'Lídl Bérlin'])('ignores case, spacing and accents in %j', (note) => {
    expect(txHash('2026-03-01', 1234, note)).toBe(base);
  });

  it.each<[string, Input]>([
    ['amount', ['2026-03-01', 1235, 'lidl berlin']],
    ['date', ['2026-03-02', 1234, 'lidl berlin']],
    ['note', ['2026-03-01', 1234, 'lidl bern']],
    ['word break', ['2026-03-01', 1234, 'lidlberlin']],
  ])('differs when the %s differs', (_, input) => {
    expect(txHash(...input)).not.toBe(base);
  });

  // Vowel signs are combining marks too, but they are not accents.
  it('keeps the marks that belong to a script', () => {
    expect(txHash('2026-03-01', 1234, 'கடை')).not.toBe(txHash('2026-03-01', 1234, 'கட'));
  });

  it.each([
    ['мой', 'мои'],
    ['все', 'всё'],
  ])('keeps %s and %s apart: only Latin accents are dropped', (a, b) => {
    expect(txHash('2026-03-01', 1234, a)).not.toBe(txHash('2026-03-01', 1234, b));
  });

  it('is always 14 hex digits', () => {
    for (let cents = 0; cents < 1000; cents++) expect(txHash('2026-03-01', cents, '')).toMatch(/^[0-9a-f]{14}$/);
  });

  it('has no collisions across 100k distinct inputs', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100_000; i++) seen.add(txHash('2026-03-01', i % 1000, `shop ${Math.floor(i / 1000)}`));
    expect(seen.size).toBe(100_000);
  });
});
