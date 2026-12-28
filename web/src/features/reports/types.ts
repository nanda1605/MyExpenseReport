export const TYPES = [
  { value: 'expense', label: 'Expense', none: 'No expenses' },
  { value: 'income', label: 'Income', none: 'No income' },
] as const;

export type ReportType = (typeof TYPES)[number];

export const typeFrom = (asked: string | null): ReportType => TYPES.find((t) => t.value === asked) ?? TYPES[0];
