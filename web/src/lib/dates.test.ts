import { formatLocalDate, todayLocal } from './dates';

afterEach(() => {
  vi.useRealTimers();
});

describe('formatLocalDate', () => {
  it('pads month and day', () => {
    expect(formatLocalDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('keeps the local day just after and just before midnight', () => {
    expect(formatLocalDate(new Date(2026, 2, 1, 0, 0, 1))).toBe('2026-03-01');
    expect(formatLocalDate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31');
  });
});

describe('todayLocal', () => {
  it('returns the current local date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2028, 1, 29, 0, 30));
    expect(todayLocal()).toBe('2028-02-29');
  });
});
