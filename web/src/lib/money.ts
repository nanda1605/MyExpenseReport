// Money is integer cents inside all logic; decimals exist only at the Sheet and UI boundary.

const PATTERNS = {
  // Optional sign, digits (plain or in groups of three), at most two decimals.
  ',': /^([+-])?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/,
  '.': /^([+-])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/,
} as const;

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

export function parseAmount(s: string, decimal: ',' | '.'): number | null {
  const match = PATTERNS[decimal].exec(s.trim());
  if (!match) return null;
  const [, sign, whole, fraction = ''] = match;
  const cents = Number(whole.replace(/[.,]/g, '')) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return sign === '-' && cents !== 0 ? -cents : cents;
}

export function parseLocaleAmount(s: string): number | null {
  return parseAmount(s, ',');
}

export function toCents(decimal: number | string): number {
  const cents = typeof decimal === 'string' ? parseLocaleAmount(decimal) : Math.round(decimal * 100);
  if (cents === null || !Number.isSafeInteger(cents)) {
    throw new RangeError(`Not an amount: ${decimal}`);
  }
  return cents === 0 ? 0 : cents; // Math.round(-0.001 * 100) is -0, which formats as "-0,00 €"
}

export function fromCents(cents: number): number {
  return cents / 100;
}

// An amount, or several joined by "+", added up. A plus still open at the end is passed over.
export function parseSum(s: string): number | null {
  let total = 0;
  for (const part of s.trim().replace(/\+$/, '').split('+')) {
    // No signs: every part is an amount of its own.
    const cents = /^\d/.test(part.trim()) ? parseLocaleAmount(part) : null;
    if (cents === null) return null;
    total += cents;
  }
  return Number.isSafeInteger(total) ? total : null;
}

const plain = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Without the currency, for an amount field: parseLocaleAmount reads it back.
export function formatAmount(cents: number): string {
  return plain.format(fromCents(cents));
}

export function formatEUR(cents: number): string {
  return eur.format(fromCents(cents));
}
