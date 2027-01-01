import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import { partner1 } from '../../test/auth';
import { renderData } from '../../test/renderData';

const member = { ...partner1, role: 'member' };

function open(path: string, user = partner1) {
  return renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    undefined,
    { user },
  );
}

const otherTab = () => screen.getByRole('link', { name: 'Other' });

it.each(['Budget', 'Import', 'Categories', 'Rules', 'Settings', 'Users', 'Export'])('leads from the menu to %s', async (name) => {
  open('/other');
  await userEvent.click(await screen.findByRole('link', { name }));
  // Import is loaded when first opened.
  expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
  expect(otherTab()).toHaveAttribute('aria-current', 'page');
});

it('hides Users from a member', async () => {
  open('/other', member);
  expect(await screen.findByRole('link', { name: 'Settings' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
});

it.each([
  ['/?date=2026-03-05', 'Input'],
  ['/calendar', 'Calendar'],
  ['/calendar/search', 'Search'],
  ['/report', 'Report'],
  ['/other/budget', 'Budget'],
])('has a screen at %s', async (path, name) => {
  open(path);
  expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
});
