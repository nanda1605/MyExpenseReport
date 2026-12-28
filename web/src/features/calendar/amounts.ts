// Amounts as the calendar writes them: the sign says what colour alone would not.
const plain = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const bare = (cents: number) => plain.format(cents / 100);
export const signed = (cents: number) => `${cents < 0 ? '−' : '+'}${plain.format(Math.abs(cents) / 100)}`;
