import { bankKey, type Profile, readProfile } from './profiles';

const headers = ['Datum', 'Text', 'Betrag'];
const profile: Profile = { mapping: { date: 0, note: 1, amount: 2, dateFormat: 'dd.MM.yyyy', decimal: ',' }, negativeIsExpense: false };
const stored = (value: Profile) => JSON.stringify({ [bankKey(headers)]: value });

it('finds the profile of this bank only', () => {
  expect(readProfile(stored(profile), headers)).toEqual(profile);
  expect(readProfile(stored(profile), ['other'])).toBeNull();
});

it.each([undefined, '', 'not json', '[1]', 'null'])('ignores %s', (json) => {
  expect(readProfile(json, headers)).toBeNull();
});

it('ignores a profile that points past the columns', () => {
  expect(readProfile(stored({ ...profile, mapping: { ...profile.mapping, note: 9 } }), headers)).toBeNull();
});
