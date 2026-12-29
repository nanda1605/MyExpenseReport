// The calendar as a 320 px phone draws it: the narrowest place in the app for seven buttons in a row.
import { screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../index.css';
import { tx } from '../test/data';
import { dataFakes, renderData } from '../test/renderData';
import { AppRoutes } from './routes';

// Phones and systems differ in their default font, so a wide one stands for them all.
beforeAll(() => (document.body.style.fontFamily = 'Verdana, "DejaVu Sans", sans-serif'));

// September is the longest month name, December a month with a sixth week in 2026.
it.each(['2026-09', '2026-12'])('fits %s: every day 44 by 44 px, and no scrolling sideways', async (month) => {
  renderData(
    <MemoryRouter initialEntries={[`/calendar?month=${month}`]}>
      <AppRoutes />
    </MemoryRouter>,
    // Large amounts, which could push the columns apart.
    dataFakes((action) =>
      action === 'listTransactions'
        ? [tx({ date: `${month}-28`, amountCents: 99999999 })]
        : action === 'getBalanceBefore'
          ? { cents: 99999999 }
          : [],
    ),
  );
  const table = await screen.findByRole('table');
  await waitFor(() => expect(table.textContent).toContain('999.999,99'));
  expect(window.innerWidth).toBe(320);

  const days = within(table).getAllByRole('button');
  expect(days.length).toBeGreaterThanOrEqual(28);
  const small = days
    .map((day) => ({ day, box: day.getBoundingClientRect() }))
    .filter(({ box }) => box.width < 44 || box.height < 44)
    .map(({ day, box }) => `${day.getAttribute('aria-label')}: ${box.width} by ${box.height}`);
  expect(small).toEqual([]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
});
