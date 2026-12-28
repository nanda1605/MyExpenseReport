// One statement line, as read from a CSV (4.1) or a PDF (4.7).
export interface RawRow {
  date: string; // local YYYY-MM-DD
  note: string;
  signedCents: number; // negative for money going out
  check?: string; // why the user has to choose whether to import it
  ignored?: string; // why a bank profile leaves it out; the user can take it back
}
