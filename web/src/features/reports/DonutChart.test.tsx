import { render } from '@testing-library/react';
import DonutChart from './DonutChart';

// The real Recharts, so that a change in how it takes colours is noticed.
it('draws one sector per slice, in its colour, hidden from screen readers', () => {
  const { container } = render(
    <DonutChart
      slices={[
        { id: 'rent', name: 'Rent', cents: 70000, color: '#222222' },
        { id: 'food', name: 'Food', cents: 30000, color: '#111111' },
      ]}
    />,
  );
  const sectors = [...container.querySelectorAll('path.recharts-sector')];
  expect(sectors.map((path) => path.getAttribute('fill'))).toEqual(['#222222', '#111111']);
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});
