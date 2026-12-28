import { render } from '@testing-library/react';
import MonthlyBars from './MonthlyBars';
import TrendLine from './TrendLine';

// The real Recharts: the screen tests replace these two.
it('draws an income and an expense bar for each month with an amount', () => {
  const { container } = render(
    <MonthlyBars points={[{ label: 'Jan', income: 500, expense: 300 }, { label: 'Feb', income: 0, expense: 100 }]} />,
  );
  const fills = [...container.querySelectorAll('.recharts-bar-rectangle path')].map((path) => path.getAttribute('fill'));
  expect(fills).toEqual(['rgb(var(--income))', 'rgb(var(--expense))', 'rgb(var(--expense))']);
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});

it('draws the trend as a line over the months', () => {
  const { container } = render(<TrendLine points={[{ label: 'Jan', cents: 100 }, { label: 'Feb', cents: 300 }]} />);
  expect(container.querySelector('path.recharts-line-curve')).toHaveAttribute('stroke', 'rgb(var(--accent))');
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});
