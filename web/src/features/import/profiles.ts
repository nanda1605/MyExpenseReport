// How each bank's columns were mapped, kept as JSON in the `importProfiles` setting. A bank is
// recognised by the header line of its file.
import type { ColumnMapping } from './csv';

export interface Profile {
  mapping: ColumnMapping;
  negativeIsExpense: boolean;
}

// The stored text comes from a Sheet anyone in the family can edit, so nothing about it is assumed.
function parse(json: string | undefined): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// What a bank is stored under.
export const bankKey = (headers: string[]) => JSON.stringify(headers);

export function readProfile(json: string | undefined, headers: string[]): Profile | null {
  const found = parse(json)[bankKey(headers)] as Partial<Profile> | undefined;
  const mapping = found?.mapping;
  if (!mapping || typeof found.negativeIsExpense !== 'boolean') return null;
  const column = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < headers.length;
  const optional = [mapping.amount, mapping.debit, mapping.credit, mapping.sign];
  const usable =
    column(mapping.date) &&
    column(mapping.note) &&
    optional.every((i) => i === undefined || column(i)) &&
    typeof mapping.dateFormat === 'string' &&
    (mapping.decimal === ',' || mapping.decimal === '.');
  return usable ? { mapping, negativeIsExpense: found.negativeIsExpense } : null;
}
