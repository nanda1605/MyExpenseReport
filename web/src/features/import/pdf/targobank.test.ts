import { account, card } from './__fixtures__/targobank';
import { BANKS } from './banks';
import { parseWithProfiles } from './profile';

const read = (text: string) => parseWithProfiles(text, BANKS);
// The entries to import; those left out are listed apart.
const rows = (text: string) =>
  read(text)
    .rows.filter((r) => !r.ignored)
    .map((r) => [r.date, r.note, r.signedCents]);
const leftOut = (text: string) =>
  read(text)
    .rows.filter((r) => r.ignored)
    .map((r) => [r.signedCents, r.ignored]);

describe('credit card', () => {
  // Without the repayment, the cash moved to the current account and the zero interest.
  it('reads the entries by their receipt date', () => {
    expect(read(card).profileId).toBe('targobank-card');
    expect(rows(card)).toEqual([
      ['2026-07-17', 'SUPERMARKT MITTE', -3729],
      ['2026-07-20', 'Baeckerei Beispiel Musterstadt DE', -410],
      ['2026-08-01', 'Testladen 1141 Musterstadt DE', -2399],
      ['2026-08-05', 'Kiosk 213 Frankfurt am DE', -895],
      ['2026-08-03', 'GUTSCHRIFT FUER EINGELOESTE', 2594],
      ['2026-08-04', 'Moebelhaus Muster Musterstadt DE', -104950],
      ['2026-08-10', 'Erstattung Moebelhaus Muster', 100000],
    ]);
  });

  // Cash from a machine is charged to the card and paid at once from the current account.
  it('leaves out a cash withdrawal together with the transfer that pays it', () => {
    const statement = (...entries: string[]) =>
      ['TARGOBANK AG', 'Kartenkonto: 4000', '20.07.26 Alter Saldo: -10,00', ...entries, '19.09.26 Neuer Saldo: -10,00'].join('\n');
    const withdrawal = '16.09.26 17.09.26 SPARKASSE MUSTERSTADT -300,00';
    const transfer = '17.09.26 17.09.26 UMBUCHUNG BARGELDABHEBUNG 300,00';
    // Of the same amount, but booked on another day.
    const other = ['10.09.26 11.09.26 Moebelhaus Muster -300,00', '12.09.26 14.09.26 Erstattung Muster 300,00'];
    expect(rows(statement(...other, withdrawal, 'MUSTERSTADT DE', transfer))).toEqual([
      ['2026-09-10', 'Moebelhaus Muster', -30000],
      ['2026-09-12', 'Erstattung Muster', 30000],
    ]);
  });

  it.each([
    ['an entry is in another layout', card.replace('Kiosk 213 Frankfurt am DE -8,95', 'Kiosk 213 -8,95 USD 9,80 1,095')],
    ['the new balance is missing', card.replace('Neuer Saldo', 'Saldo')],
  ])('refuses the statement when %s', (_, text) => {
    expect(() => read(text)).toThrow('cannot be read');
  });
});

describe('current account', () => {
  it('reads the current account only, leaving out moves between own accounts and PayPal', () => {
    expect(read(account).profileId).toBe('targobank-account');
    expect(rows(account)).toEqual([
      ['2026-07-01', 'Beispiel Versicherung AG R123.4 01.07.2026 - 01.08.2026 69,46 Mustermann,', -6946],
      ['2026-07-08', 'ERIKA MUSTERMANN ANDEREKARTE', -8462],
      ['2026-07-08', 'MAX BEISPIEL', -10000],
      ['2026-07-28', 'Muster GmbH Lohn/Gehalt 000/202607', 300000],
      ['2026-07-30', 'Beispiel Bank AG LEISTUNGEN PER 30.07.2026,', -8811],
    ]);
  });

  it('keeps money PayPal pays in', () => {
    const text = [
      'F I N A N Z S T A T U S vom 01.07.2026 - 31.07.2026',
      'Girokonten',
      'KOMFORT-KONTO 1111111111 EUR 53,00',
      'Summe EUR 53,00',
      'KOMFORT-KONTO 1111111111 EUR',
      '30.06. DI ANFANGSSALDO 10,00',
      '02.07. DO GUTSCHRIFT 43,00 53,00',
      'PayPal Europe S.a.r.l. et Cie S.C.A',
      '31.07. FR ENDSALDO 53,00',
    ].join('\n');
    expect(rows(text)).toEqual([['2026-07-02', 'PayPal Europe S.a.r.l. et Cie S.C.A', 4300]]);
  });

  it('dates December entries of a January statement in the year before', () => {
    const text = account.replace('vom 01.07.2026 - 31.07.2026', 'vom 01.01.2027 - 31.01.2027').replace('01.07. MI SEPA', '31.12. DO SEPA');
    expect(read(text).rows[0].date).toBe('2026-12-31');
  });

  it.each([
    ['a balance does not follow', account.replace('84,62 502,92', '84,62 500,00')],
    ['the closing balance is missing', account.replace('31.07. FR ENDSALDO 2.562,05', '')],
    ['the closing balance differs', account.replace('ENDSALDO 2.562,05', 'ENDSALDO 2.500,00')],
    ['the period is missing', account.replace('vom 01.07.2026 - 31.07.2026', '')],
  ])('refuses the statement when %s', (_, text) => {
    expect(() => read(text)).toThrow('cannot be read');
  });
});

it('does not take the fee summary for a statement', () => {
  expect(() => read('TARGOBANK AG\nEntgeltaufstellung\nInsgesamt gezahlte Entgelte 0,00 EUR')).toThrow('cannot be read');
});

const cardOf = (...entries: string[]) =>
  ['TARGOBANK AG', 'Kartenkonto: 4000', '20.07.26 Alter Saldo: -10,00', ...entries, '19.09.26 Neuer Saldo: -10,00'].join('\n');
const transfer = '17.09.26 17.09.26 UMBUCHUNG BARGELDABHEBUNG 100,00';
const purchase = '16.09.26 17.09.26 Moebelhaus Muster -100,00';
const machine = '16.09.26 17.09.26 SPARKASSE MUSTERSTADT -100,00';
const refund = '17.09.26 18.09.26 Erstattung Muster 100,00';

// Nothing in the text says which of the two was the cash, so both stay to be chosen in the preview.
it('drops no entry when two could be the cash withdrawal', () => {
  expect(rows(cardOf(purchase, machine, transfer, refund)).map((r) => r[1])).toEqual([
    'Moebelhaus Muster',
    'SPARKASSE MUSTERSTADT',
    'Erstattung Muster',
  ]);
});

it('marks the two that could be the cash, so that the user chooses', () => {
  const marked = read(cardOf(purchase, machine, transfer, refund)).rows.filter((r) => r.check);
  expect(marked.map((r) => r.note)).toEqual(['Moebelhaus Muster', 'SPARKASSE MUSTERSTADT']);
  expect(marked[0].check).toContain('cash withdrawal');
});

it('marks a lone entry when there are two transfers for it', () => {
  const statement = cardOf(machine, transfer, transfer, '18.09.26 19.09.26 Kiosk -100,00');
  expect(read(statement).rows.filter((r) => !r.ignored).map((r) => [r.note, !!r.check])).toEqual([
    ['SPARKASSE MUSTERSTADT', true],
    ['Kiosk', false],
  ]);
});

it('drops both withdrawals when there are two transfers for two entries', () => {
  const statement = cardOf(machine, machine, transfer, transfer, '18.09.26 19.09.26 Kiosk -1,00', '18.09.26 19.09.26 Storno Kiosk 1,00');
  expect(rows(statement).map((r) => r[1])).toEqual(['Kiosk', 'Storno Kiosk']);
});

// Two entries that cancel out leave the balances right, so those cannot tell that they are missing.
it.each([
  ['the amount is not last', ['01.09.26 02.09.26 Shop -9,00 USD 9,80 1,095', '03.09.26 04.09.26 Shop 9,00 USD 9,80 1,095']],
  ['the amount is on a line of its own', ['01.09.26 02.09.26 SPARKASSE', '-9,00', '03.09.26 04.09.26 SPARKASSE', '9,00']],
  ['a second amount follows the first', ['01.09.26 02.09.26 Shop -9,00 9,80', '03.09.26 04.09.26 Shop 9,00 -9,80']],
])('refuses a card statement when %s', (_, entries) => {
  expect(() => read(cardOf('05.09.26 06.09.26 Kiosk -1,00', '05.09.26 06.09.26 Storno 1,00', ...entries))).toThrow('cannot be read');
});

it('refuses an account statement with offsetting entries it cannot read', () => {
  const text = account.replace('07.07. DI UMBUCHUNG', '06.07. MO GUTSCHRIFT 9,00 USD\n06.07. MO LASTSCHRIFT 9,00 USD\n07.07. DI UMBUCHUNG');
  expect(() => read(text)).toThrow('cannot be read');
});

const savings = [
  'EUR TAGESGELDKONTO 2222222222 EUR',
  '01.07. MI ANFANGSSALDO 2.800,00',
  '02.07. DO GUTSCHRIFT 5,00 2.805,00',
  '31.07. FR ENDSALDO 2.805,00',
].join('\n');

it('refuses a statement without a current account', () => {
  const text = ['F I N A N Z S T A T U S vom 01.07.2026 - 31.07.2026', 'Geldanlage & Investments', savings].join('\n');
  expect(() => read(text)).toThrow('cannot be read');
});

it('finds the current account wherever it stands', () => {
  const at = account.indexOf('Monatsübersicht');
  expect(rows(account.slice(0, at) + savings + '\n' + account.slice(at))).toEqual(rows(account));
});

it('refuses two current accounts rather than read one of them', () => {
  const second = ['KOMFORT-KONTO 3333333333 EUR', '01.07. MI ANFANGSSALDO 1,00', '31.07. FR ENDSALDO 1,00'].join('\n');
  const text = account.replace('Summe EUR 2.562,05', 'PLUS-KONTO 3333333333 EUR 1,00\nSumme EUR 2.563,05') + '\n' + second;
  expect(() => read(text)).toThrow('cannot be read');
});

it('refuses two listed current accounts even if only one has its transactions', () => {
  const text = account.replace('Summe EUR 2.562,05', 'PLUS-KONTO 3333333333 EUR 1,00\nSumme EUR 2.563,05');
  expect(() => read(text)).toThrow('cannot be read');
});

it('hands over what it leaves out, with the reason', () => {
  expect(leftOut(card)).toEqual([
    [50000, 'Card repayment'],
    [-10000, 'Cash withdrawal'], // the withdrawal
    [10000, 'Cash withdrawal'], // and the transfer that pays it
  ]);
  expect(leftOut(account).map(([, why]) => why)).toContain('Move between own accounts');
  expect(leftOut(account).map(([, why]) => why)).toContain('PayPal, imported from its own CSV');
});

describe('other forms of the current account statement', () => {
  // Statements up to May 2026 print the dates of the entries without a closing dot.
  const older = account.replace(/(\d{2}\.\d{2})\. (MO|DI|MI|DO|FR|SA|SO) /g, '$1 $2 ');

  it('reads dates without a closing dot', () => {
    expect(older).not.toBe(account);
    expect(rows(older)).toEqual(rows(account));
    expect(leftOut(older)).toEqual(leftOut(account));
  });

  // A change of a transfer limit is printed like an entry, with the unchanged balance alone.
  const before = '08.07. MI ÜBERWEISUNG TARGO OLB 100,00 402,92';
  const notice = '08.07. MI Änderung des Tageslimits für Überweisungen 502,92\nNeues Tageslimit: 10.000,00 EUR';

  it('passes over a notice that moves no money, and keeps it out of the entry above', () => {
    const noticed = account.replace(before, `${notice}\n${before}`);
    expect(noticed).not.toBe(account);
    expect(rows(noticed)).toEqual(rows(account));
    expect(leftOut(noticed)).toEqual(leftOut(account));
  });

  // A card hold is announced with its amount, and booked for real later.
  it("passes over a reserved amount that has not moved the balance", () => {
    const reserved = account.replace(before, `08.07. MI RESERV. BETRAG POS EUR 15,00 502,92\nAUTORISIERUNGSNR 000000\n${before}`);
    expect(rows(reserved)).toEqual(rows(account));
    expect(leftOut(reserved)).toEqual(leftOut(account));
  });

  // Two bookings whose balance column is lost, each as large as the balance. They cancel out, so the
  // closing balance would still agree.
  it('refuses lines with one amount, the balance, that are not a known notice', () => {
    const lost = account.replace(before, `08.07. MI SEPA LASTSCHRIFT 502,92\n08.07. MI GUTSCHRIFT 502,92\n${before}`);
    expect(() => read(lost)).toThrow('cannot be read');
  });

  // As the bank words its notices: changed transfer limits, and the overdraft interest rates.
  it.each([
    'Änderung des Betragslimits pro Überweisung oder',
    'Auftrag zur Änderung des Tageslimits für',
    'SOLLZINSSÄTZE: FÜR VEREINBARTE DISPOSITIONSKREDITE',
  ])('passes over the notice "%s"', (label) => {
    const noticed = account.replace(before, `08.07. MI ${label} 502,92\n${before}`);
    expect(rows(noticed)).toEqual(rows(account));
  });

  it('refuses a dated line with one amount that is not the balance', () => {
    const odd = account.replace(before, `${notice.replace('502,92', '12,00')}\n${before}`);
    expect(() => read(odd)).toThrow('cannot be read');
  });
});
