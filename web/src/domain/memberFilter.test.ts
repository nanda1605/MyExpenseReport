import { tx } from '../test/data';
import { filterByMember } from './memberFilter';

const mine = tx({ id: 'tx-00000001', createdBy: 'partner1@example.com' });
const theirs = tx({ id: 'tx-00000002', createdBy: 'partner@example.com' });
const rows = [mine, theirs];

it.each([
  ['everyone', rows],
  ['me', [mine]],
  ['partner', [theirs]],
] as const)('"%s" goes by who entered it', (filter, expected) => {
  expect(filterByMember(rows, filter, 'partner1@example.com')).toEqual(expected);
});

// A cell in the Users tab may have had a space, on either side of a later tidy-up.
it.each([
  ['the entry', 'partner1@example.com ', 'partner1@example.com'],
  ['the signed-in user', 'partner1@example.com', ' partner1@example.com'],
])('ignores spaces around the email of %s', (_, stored, signedIn) => {
  const entry = { ...mine, createdBy: stored };
  expect(filterByMember([entry, theirs], 'me', signedIn)).toEqual([entry]);
  expect(filterByMember([entry, theirs], 'partner', signedIn)).toEqual([theirs]);
});

// The server takes an email for the same person whatever its case.
it('ignores the case of the email', () => {
  expect(filterByMember(rows, 'me', 'Partner1@Example.com')).toEqual([mine]);
});
