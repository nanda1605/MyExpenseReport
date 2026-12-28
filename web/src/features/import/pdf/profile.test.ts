import type { RawRow } from '../types';
import { type BankProfile, ImportError, parseWithProfiles } from './profile';

const TEXT = 'Testbank Kontoauszug\n01.03.2026 REWE Markt -40,00\n02.03.2026 Gehalt 2.000,00';

// What a real profile does, in little: recognise the bank, then read its lines.
const testbank: BankProfile = {
  id: 'testbank',
  name: 'Testbank',
  matches: (text) => text.startsWith('Testbank'),
  parse: (text) =>
    [...text.matchAll(/^(\d\d)\.(\d\d)\.(\d{4}) (.+) (-?[\d.]+,\d\d)$/gm)].map(([, day, month, year, note, amount]) => ({
      date: `${year}-${month}-${day}`,
      note,
      signedCents: Math.round(Number(amount.replace(/\./g, '').replace(',', '.')) * 100),
    })),
};
const stub = (change: Partial<BankProfile>): BankProfile => ({ ...testbank, ...change });

const refused = (profiles: BankProfile[], text = TEXT) => {
  try {
    parseWithProfiles(text, profiles);
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return error as ImportError;
  }
  throw new Error('nothing was refused');
};

it('reads the rows with the profile that recognises the text', () => {
  const other = stub({ id: 'other', matches: () => false });
  const rows: RawRow[] = [
    { date: '2026-03-01', note: 'REWE Markt', signedCents: -4000 },
    { date: '2026-03-02', note: 'Gehalt', signedCents: 200000 },
  ];
  expect(parseWithProfiles(TEXT, [other, testbank])).toEqual({ rows, profileId: 'testbank' });
});

it('takes the first profile that recognises it', () => {
  expect(parseWithProfiles(TEXT, [stub({ id: 'first' }), testbank]).profileId).toBe('first');
});

it.each([
  ['there are no profiles yet', []],
  ['no profile recognises the text', [stub({ matches: () => false })]],
  // A changed layout must not pass for a statement without entries.
  ['the profile finds no rows', [stub({ parse: () => [] })]],
  [
    'the profile fails on the text',
    [
      stub({
        parse: () => {
          throw new TypeError('unexpected line');
        },
      }),
    ],
  ],
])('refuses the file when %s, and says to use CSV', (_case, profiles) => {
  const error = refused(profiles);
  expect(error.code).toBe('UNSUPPORTED_PDF');
  expect(error.message).toMatch(/use .*CSV/i);
});
