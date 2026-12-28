// What a bank's PDF statement parser has to provide (task 4.7). The first real one comes in 4.9.
import type { RawRow } from '../types';

export interface BankProfile {
  id: string;
  name: string;
  matches(text: string): boolean; // whether this is a statement of this bank
  parse(text: string): RawRow[];
}

const MESSAGES = {
  UNSUPPORTED_PDF: 'This PDF statement cannot be read. Please use the CSV export from your bank instead.',
  NO_TEXT_LAYER: 'This PDF holds only images, such as a scan, so it has no text to read. Please use the CSV export from your bank.',
};

// For a statement only partly readable. An import without those pages would look complete.
const partlyScanned = (pages: number[]) =>
  `This PDF has large pictures on ${pages.length === 1 ? 'page' : 'pages'} ${pages.join(', ')}, and entries in a picture would be missed. Please use the CSV export from your bank.`;

export class ImportError extends Error {
  readonly code: keyof typeof MESSAGES;

  constructor(code: keyof typeof MESSAGES, { scannedPages, ...options }: ErrorOptions & { scannedPages?: number[] } = {}) {
    super(scannedPages ? partlyScanned(scannedPages) : MESSAGES[code], options);
    this.name = 'ImportError';
    this.code = code;
  }
}

export function parseWithProfiles(text: string, profiles: BankProfile[]): { rows: RawRow[]; profileId: string } {
  let cause: unknown;
  try {
    const profile = profiles.find((p) => p.matches(text));
    const rows = profile?.parse(text) ?? [];
    // No rows most likely means a layout the profile does not know.
    if (profile && rows.length > 0) return { rows, profileId: profile.id };
  } catch (error) {
    cause = error;
  }
  throw new ImportError('UNSUPPORTED_PDF', { cause });
}
