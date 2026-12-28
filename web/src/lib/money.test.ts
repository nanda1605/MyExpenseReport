import { formatEUR, fromCents, parseAmount, parseLocaleAmount, toCents } from './money';

describe('toCents', () => {
  it('rounds away float drift in numbers', () => {
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(12.34)).toBe(1234);
  });

  it('never returns negative zero', () => {
    expect(Object.is(toCents(-0.001), 0)).toBe(true);
    expect(Object.is(toCents(-0), 0)).toBe(true);
    expect(formatEUR(toCents(-0.001))).toBe('0,00\u00a0€');
  });

  it('reads strings as de-DE', () => {
    expect(toCents('1.234,56')).toBe(123456);
    expect(toCents('12,34')).toBe(1234);
    expect(toCents('1.234')).toBe(123400);
    expect(toCents('1.234')).toBe(parseLocaleAmount('1.234'));
  });

  it('throws RangeError on input that is not an amount', () => {
    expect(() => toCents('abc')).toThrow(RangeError);
    expect(() => toCents(Number.NaN)).toThrow(RangeError);
    expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('parseAmount', () => {
  it.each([
    ['12.34', '.', 1234],
    ['1.234,56', ',', 123456],
    ['1,234.56', '.', 123456],
    ['1234567,8', ',', 123456780],
    ['-12,50', ',', -1250],
    ['+12,50', ',', 1250],
    ['  7  ', ',', 700],
    ['-0,00', ',', 0],
  ] as const)('parses %j with decimal %j', (input, decimal, cents) => {
    expect(parseAmount(input, decimal)).toBe(cents);
  });

  it.each([
    ['', ','],
    ['abc', ','],
    ['12abc', ','],
    ['-', ','],
    ['1.5', ','], // not a valid thousands group, must not become 15
    ['1,5', '.'],
    ['12.34,5', ','],
    ['1,234', ','], // more than two decimals
    ['1,2,3', ','],
    ['99999999999999999', ','], // beyond safe integer cents
  ] as const)('returns null for %j with decimal %j', (input, decimal) => {
    expect(parseAmount(input, decimal)).toBeNull();
  });
});

describe('parseLocaleAmount', () => {
  it('parses de-DE input', () => {
    expect(parseLocaleAmount('1.234,56')).toBe(123456);
    expect(parseLocaleAmount('-12,50')).toBe(-1250);
  });

  it('returns null for empty or invalid input', () => {
    expect(parseLocaleAmount('')).toBeNull();
    expect(parseLocaleAmount('abc')).toBeNull();
  });
});

describe('fromCents and formatEUR', () => {
  it('converts cents back to a decimal', () => {
    expect(fromCents(1234)).toBe(12.34);
  });

  it('formats as de-DE euros', () => {
    // Intl separates the number and the symbol with a non-breaking space.
    expect(formatEUR(123456)).toBe('1.234,56\u00a0€');
    expect(formatEUR(-50)).toBe('-0,50\u00a0€');
  });
});
