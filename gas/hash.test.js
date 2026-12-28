const vectors = require('../shared/hash-vectors.json');
const { Hash } = require('./hash.js');

// web/src/domain/hash.test.ts checks the same file, so the two implementations cannot drift.
describe('Hash.txHash shared vectors', () => {
  it.each(vectors.map((v) => [v.in, v.out]))('hashes %j', (input, out) => {
    expect(Hash.txHash(...input)).toBe(out);
  });
});

describe('Hash.txHash', () => {
  it('ignores case and spacing, but not the amount', () => {
    const base = Hash.txHash('2026-03-01', 1234, 'lidl berlin');
    expect(Hash.txHash('2026-03-01', 1234, '  LIDL   Berlin ')).toBe(base);
    expect(Hash.txHash('2026-03-01', 1235, 'lidl berlin')).not.toBe(base);
  });

  it('drops accents from Latin letters only', () => {
    expect(Hash.txHash('2026-03-01', 1234, 'мой')).not.toBe(Hash.txHash('2026-03-01', 1234, 'мои'));
  });

  it('has no collisions across 100k distinct inputs', () => {
    const seen = new Set();
    for (let i = 0; i < 100_000; i++) seen.add(Hash.txHash('2026-03-01', i % 1000, `shop ${Math.floor(i / 1000)}`));
    expect(seen.size).toBe(100_000);
  });
});

describe('Hash.exactHash', () => {
  it('tells apart texts that the dedupe hash treats as one', () => {
    const hashes = ['CAFÉ', 'café', 'cafe', 'cafe ', 'ca  fe', 'ca fe'].map(Hash.exactHash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it('gives the same 14 characters for the same text', () => {
    expect(Hash.exactHash('CAFÉ')).toBe(Hash.exactHash('CAFÉ'));
    expect(Hash.exactHash('')).toMatch(/^[0-9a-f]{14}$/);
  });
});
