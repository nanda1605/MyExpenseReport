import { screen, waitFor } from '@testing-library/react';
import { dataFakes, renderData } from '../test/renderData';
import { MemberChip } from './MemberChip';

const members = [{ email: 'Partner@example.com', displayName: 'Partner 2', color: '#1d4ed8' }];
const fakes = () => dataFakes((action) => (action === 'listUsers' ? members : []));
const dot = () => screen.getByTestId('member-dot');

it("shows the member's name beside their colour", async () => {
  renderData(<MemberChip email="partner@example.com" name="Old name" />, fakes());
  expect(await screen.findByText('Partner 2')).toBeInTheDocument();
  expect(dot()).toHaveStyle({ backgroundColor: '#1d4ed8' });
});

it.each([' partner@example.com ', 'PARTNER@example.com '])('knows the member written as "%s"', async (email) => {
  renderData(<MemberChip email={email} name="Old name" />, fakes());
  expect(await screen.findByText('Partner 2')).toBeInTheDocument();
  expect(dot()).toHaveStyle({ backgroundColor: '#1d4ed8' });
});

// A member is not told about deactivated people.
it('falls back to the name stored with the entry, then to the email', async () => {
  const { call } = renderData(<MemberChip email="gone@example.com" name="Gone" />, fakes());
  await waitFor(() => expect(call).toHaveBeenCalledWith('listUsers'));
  expect(screen.getByText('Gone')).toBeInTheDocument();
});

it('uses the email when no name was stored', async () => {
  renderData(<MemberChip email="typed@example.com" name="" />, fakes());
  expect(await screen.findByText('typed')).toBeInTheDocument();
});
