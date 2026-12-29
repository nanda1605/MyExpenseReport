// The two Targobank PDF statements (task 4.9): the credit card bill and the current account's
// "Finanzstatus". Money moved between the family's own accounts is left out, as it is neither income
// nor spending. What is left out is marked with the reason, so that the user sees it and can take it back. Each statement's balances must add up, so that no entry is dropped or misread unseen.
import { parseAmount } from '../../../lib/money';
import type { RawRow } from '../types';
import type { BankProfile } from './profile';

const AMOUNT = String.raw`-?[\d.]+,\d{2}`;

// Throws rather than give part of a statement; parseWithProfiles reports it as unreadable.
function check(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(what);
}

function cents(text: string | undefined): number {
  const value = text === undefined ? null : parseAmount(text, ',');
  check(value !== null, 'an amount or balance is missing');
  return value;
}

// ---- Credit card ----------------------------------------------------------------------------

// Receipt date, booking date, description, amount. The margin may put print marks before them.
// Every line with both dates is an entry, and has to be read as one.
const CARD_DATES = /\d{2}\.\d{2}\.\d{2} \d{2}\.\d{2}\.\d{2}/;
// A description ending in a number like this means that the last one was not the euro amount.
const SECOND_AMOUNT = /\d,\d{2}( [A-Z]{3})?$/;
const CARD_ENTRY = new RegExp(String.raw`(\d{2})\.(\d{2})\.(\d{2}) (\d{2}\.\d{2}\.\d{2}) (.+) (${AMOUNT})$`);

// The repayment from the current account.
const REPAYMENT = /^Gutschrift Kreditkartenabrechnung/i;
// Cash from a machine is charged to the card and at once paid from the current account. Both lines
// are left out: this transfer, and the withdrawal of the same amount booked the same day.
const CASH_TRANSFER = /^Umbuchung Bargeldabhebung/i;

const CASH = 'Cash withdrawal';

interface CardEntry extends RawRow {
  booked: string;
}

const MAYBE_CASH = 'This or another entry of this amount was the cash withdrawal. Leave the withdrawal out.';

// Nothing but the day and the amount ties a withdrawal to its transfer. If more entries fit than there
// are transfers, or fewer, none is picked: the user chooses in the preview.
function withoutCash(entries: CardEntry[]): CardEntry[] {
  const transfers = entries.filter((entry) => CASH_TRANSFER.test(entry.note));
  const out = new Set(transfers);
  for (const { booked, signedCents } of transfers) {
    const same = (e: CardEntry) => e.booked === booked && Math.abs(e.signedCents) === Math.abs(signedCents);
    const paid = transfers.filter(same);
    const taken = entries.filter((e) => same(e) && !CASH_TRANSFER.test(e.note) && e.signedCents === -signedCents);
    for (const entry of taken) {
      if (taken.length === paid.length) out.add(entry);
      else entry.check = MAYBE_CASH;
    }
  }
  for (const entry of out) entry.ignored = CASH;
  return entries;
}

const card: BankProfile = {
  id: 'targobank-card',
  name: 'Targobank credit card',
  matches: (text) => text.includes('TARGOBANK') && text.includes('Kartenkonto') && text.includes('Alter Saldo'),
  parse(text) {
    const balance = (label: string) => cents(new RegExp(`${label} Saldo: (${AMOUNT})`).exec(text)?.[1]);
    const entries: CardEntry[] = [];
    for (const line of text.split('\n')) {
      const found = CARD_ENTRY.exec(line);
      // Two entries that cancel out would not show in the balances if they were skipped.
      check(found ? !SECOND_AMOUNT.test(found[5]) : !CARD_DATES.test(line), 'an entry is in an unknown layout');
      if (!found) continue;
      const [, day, month, year, booked, note, amount] = found;
      entries.push({ date: `20${year}-${month}-${day}`, booked, note, signedCents: cents(amount) });
    }
    const total = entries.reduce((sum, row) => sum + row.signedCents, balance('Alter'));
    check(total === balance('Neuer'), 'the entries do not add up to the new balance');
    // Interest of 0,00 is listed every month.
    return withoutCash(entries)
      .filter((row) => row.signedCents !== 0)
      .map(({ date, note, signedCents, check: doubt, ignored }) => {
        const why = REPAYMENT.test(note) ? 'Card repayment' : ignored;
        return { date, note, signedCents, ...(doubt ? { check: doubt } : {}), ...(why ? { ignored: why } : {}) };
      });
  },
};

// ---- Current account ------------------------------------------------------------------------

// Booking date, weekday, kind of booking, amount, balance after it. Statements up to May 2026 print the
// date without its closing dot.
const ACCOUNT_ENTRY = new RegExp(String.raw`(\d{2})\.(\d{2})\.? (?:MO|DI|MI|DO|FR|SA|SO) (.+?) (${AMOUNT}) (${AMOUNT})$`);

// Every line starting like this is an entry or a balance.
const ACCOUNT_DATE = /\d{2}\.\d{2}\.? (MO|DI|MI|DO|FR|SA|SO) /;
// Notices printed like an entry but with the balance alone: a changed transfer limit, and the
// overdraft interest rates.
const NOTICE = new RegExp(
  String.raw`(?:MO|DI|MI|DO|FR|SA|SO) (?:(?:Auftrag zur )?Änderung des (?:Tages|Betrags)limits|SOLLZINSSÄTZE:) .*?(${AMOUNT})$`,
);

// Where the current account's transactions begin. The statement lists the current accounts first, and
// each account's transactions under a heading with its number.
function openingLine(lines: string[]): number {
  const listed = lines.findIndex((line) => line.endsWith('Girokonten'));
  check(listed >= 0, 'there is no current account');
  const numbers = new Set<string>();
  for (const line of lines.slice(listed + 1)) {
    if (/^(Summe|Geldanlage|Kreditkarten)/.test(line)) break;
    const number = /(\d{6,}) [A-Z]{3}\b/.exec(line)?.[1];
    if (number) numbers.add(number);
  }
  // One listed without its transactions would be left out unseen.
  check(numbers.size === 1, 'there is not exactly one current account');
  let heading = '';
  const starts: number[] = [];
  lines.forEach((line, i) => {
    heading = /(\d{6,}) EUR$/.exec(line)?.[1] ?? heading;
    if (line.includes('ANFANGSSALDO') && numbers.has(heading)) starts.push(i);
  });
  check(starts.length === 1, "the current account's transactions are not there once");
  return starts[0];
}

// What ends the lines below an entry: the next page's furniture, or the closing balance.
const END_OF_DETAILS = /^(KH\.|_|Seite |Summe )|ENDSALDO/;
// Lines below an entry that are references, not who or what it was.
const REFERENCE = /^(Kundenreferenz|Gl(ä|ae)ubiger|Mandat|IBAN|BIC|AM \d{2}\.\d{2}\.\d{4})/;
const IBAN = /(IBAN:? ?)?\b(DE\d{20}|LU\d{2}[A-Z0-9]{16}|NL\d{2}[A-Z]{4}\d{10})\b/g;

// Who and what: the first two lines below the entry that say so.
function details(lines: string[], from: number): string[] {
  const found: string[] = [];
  for (let i = from; i < lines.length && found.length < 2; i++) {
    if (ACCOUNT_DATE.test(lines[i]) || END_OF_DETAILS.test(lines[i])) break;
    const line = lines[i].replace(/^[0-9VXR] /, '');
    if (!REFERENCE.test(line)) found.push(line.replace(IBAN, '').trim());
  }
  return found;
}

// Moves between own accounts and to the own cards. PayPal is imported from its own CSV.
function whyLeftOut(kind: string, note: string, signedCents: number): string | undefined {
  if (/BARGELDABHEBUNG/.test(kind)) return CASH;
  if (/TARGOBANK VISA/.test(kind)) return 'Card repayment';
  if (/^INTERNE UMBUCHUNG/.test(kind)) return 'Move between own accounts';
  if (signedCents < 0 && note.startsWith('PayPal Europe')) return 'PayPal, imported from its own CSV';
}

const account: BankProfile = {
  id: 'targobank-account',
  name: 'Targobank current account',
  matches: (text) => text.includes('F I N A N Z S T A T U S') && text.includes('ANFANGSSALDO'),
  parse(text) {
    const period = /vom \d{2}\.\d{2}\.\d{4} - \d{2}\.(\d{2})\.(\d{4})/.exec(text);
    check(period !== null, 'the period is missing');
    const [, endMonth, endYear] = period;

    const lines = text.split('\n');
    const start = openingLine(lines);
    let balance = cents(new RegExp(`ANFANGSSALDO (${AMOUNT})$`).exec(lines[start] ?? '')?.[1]);

    const rows: RawRow[] = [];
    for (let i = start + 1; i < lines.length; i++) {
      const closing = new RegExp(`ENDSALDO (${AMOUNT})$`).exec(lines[i]);
      if (closing) {
        check(cents(closing[1]) === balance, 'the closing balance differs');
        return rows;
      }
      const found = ACCOUNT_ENTRY.exec(lines[i]);
      if (!found) {
        // Only a known notice, with the balance as it stands, is passed over. Any other line with one
        // amount may be a booking that lost a column.
        const stated = NOTICE.exec(lines[i])?.[1];
        check(!ACCOUNT_DATE.test(lines[i]) || (stated !== undefined && cents(stated) === balance), 'an entry is in an unknown layout');
        continue;
      }
      const [, day, month, kind, amount, after] = found;
      // A card hold: announced here with its amount, and booked for real by a later entry.
      if (kind.startsWith('RESERV. BETRAG') && cents(after) === balance) continue;
      // The statement has one column each for money out and in; the balance tells which it was.
      const change = cents(after) - balance;
      check(Math.abs(change) === cents(amount), 'a balance does not follow from the one before');
      balance = cents(after);

      const note = details(lines, i + 1).join(' ') || kind;
      const ignored = whyLeftOut(kind, note, change);
      // Only a December entry on a January statement is of the year before.
      const year = month > endMonth ? Number(endYear) - 1 : Number(endYear);
      rows.push({ date: `${year}-${month}-${day}`, note, signedCents: change, ...(ignored ? { ignored } : {}) });
    }
    throw new Error('the closing balance is missing');
  },
};

export const TARGOBANK: BankProfile[] = [card, account];
