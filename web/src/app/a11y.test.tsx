// Every main screen: what axe can tell without a layout (names, labels, roles), and 44 px targets.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { todayLocal } from '../lib/dates';
import { partner1 } from '../test/auth';
import { tx } from '../test/data';
import { dataFakes, renderData } from '../test/renderData';
import { AppRoutes } from './routes';

const today = todayLocal();
const category = (id: string, name: string, type = 'expense') => ({ id, name, type, icon: '🛒', color: '#111111', order: 0, archived: false });
const person = { email: partner1.email, displayName: partner1.displayName, role: 'owner', color: '#0f766e', active: true };
const DATA: Record<string, unknown> = {
  listCategories: [category('food', 'Food'), category('rent', 'Rent'), category('pay', 'Salary', 'income')],
  listTransactions: [tx({ date: today, createdBy: partner1.email })],
  getSettings: { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0 },
  getBalanceBefore: { cents: 0 },
  getBudgets: [{ category: 'food', month: 'default', amountCents: 20000 }],
  listRules: [{ id: 'r1', pattern: 'lidl', category: 'food', order: 0, isRegex: false }],
  listImports: [{ batchId: 'b1', filename: 'a.csv', importedAt: `${today}T10:00:00.000Z`, importedBy: partner1.email, rowCount: 2, skippedDuplicates: 0, status: 'active' }],
  listShares: {
    securities: [{ id: 's1', name: 'Sample ETF', type: 'etf', ticker: 'AMS:TEST', currency: 'EUR', manualPrice: null, quote: 25 }],
    trades: [{ id: 't1', date: today, securityId: 's1', kind: 'buy', quantity: 10, price: 20, feeCents: 99, totalCents: 20099, account: 'Partner 1', createdAt: `${today}T10:00:00.000Z` }],
  },
  listUsers: [person],
  listAllUsers: [person],
};

function open(path: string) {
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    dataFakes((action) => DATA[action] ?? []),
  );
}

// jsdom lays nothing out, so size is read from the classes; calendar.layout.test.tsx measures the calendar. A radio or checkbox is hit by its label.
const TALL = /(^|\s)(min-h|h|size)-(11|12|14|16|20|24)(\s|$)/;
function smallTargets(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>('a[href], button, select, textarea, input, summary')]
    .filter((element) => !element.closest('.sr-only, [hidden]') && !element.classList.contains('sr-only'))
    .map((element) => (element.matches('input[type="radio"], input[type="checkbox"]') ? (element.closest('label') ?? element) : element))
    .filter((target) => !TALL.test(target.getAttribute('class') ?? ''))
    .map((target) => target.outerHTML.slice(0, 160));
}

async function check(root: HTMLElement = document.body) {
  // Contrast needs real colours; tokens.test.ts checks them.
  const results = await axe(root, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
  expect(smallTargets(root)).toEqual([]);
}

// Loaded once it asks the server for nothing more.
const settled = () => waitFor(() => expect(screen.queryByText(/Loading…/)).not.toBeInTheDocument(), { timeout: 5000 });

it.each([
  ['/', 'Input'],
  ['/calendar', 'Calendar'],
  [`/calendar?day=${today}`, 'Calendar'],
  ['/calendar/search?q=lidl', 'Search'],
  ['/report', 'Report'],
  ['/report?view=annual', 'Report'],
  ['/other/budget', 'Budget'],
  ['/shares', 'Shares'],
  ['/shares/input', 'Shares'],
  ['/shares/share', 'New share'],
  ['/other', 'Other'],
  ['/other/settings', 'Settings'],
  ['/other/categories', 'Categories'],
  ['/other/rules', 'Rules'],
  ['/other/users', 'Users'],
  ['/other/export', 'Export'],
  ['/other/import', 'Import'],
  ['/other/import/history', 'Import history'],
])(
  'the screen at %s is accessible',
  async (path, heading) => {
    open(path);
    await screen.findByRole('heading', { name: heading }, { timeout: 5000 });
    await settled();
    await check();
  },
  20000,
);

it('the sheet for editing an entry is accessible', async () => {
  open(`/calendar?day=${today}`);
  const day = await screen.findByRole('region');
  await userEvent.click(await within(day).findByRole('button', { name: /Food/ }));
  await check(screen.getByRole('dialog'));
}, 20000);
