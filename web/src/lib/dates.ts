// Date-only values are local `YYYY-MM-DD`. Never use toISOString(): it is UTC and can shift the day.
export function formatLocalDate(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

// Noon, so no clock change can move the day.
export const parseLocalDate = (date: string) => new Date(`${date}T12:00:00`);

// A real calendar day written as YYYY-MM-DD.
export const isDay = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && formatLocalDate(parseLocalDate(date)) === date;

// The YYYY-MM to show for what an address asks: this month if it names none that exists.
export const shownMonth = (asked: string | null) => (isDay(`${asked}-01`) ? asked! : todayLocal().slice(0, 7));

export function addMonths(yyyyMm: string, months: number) {
  const [year, month] = yyyyMm.split('-').map(Number);
  const index = year * 12 + month - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function todayLocal(): string {
  return formatLocalDate(new Date());
}
