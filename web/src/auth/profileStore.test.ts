import { idbStore } from '../data/offlineQueue';
import { partner1 } from '../test/auth';
import { memoryStore } from '../test/data';
import { createProfileStore } from './profileStore';

const partner = { ...partner1, email: 'partner@example.com' };

describe.each([['memory', memoryStore], ['IndexedDB', idbStore]])('in %s', (_name, make) => {
  const profiles = createProfileStore(make());

  it('deletes the profile only on a match', async () => {
    await profiles.begin(partner1.email);
    await profiles.set(partner1);
    await profiles.delIf(() => false);
    expect(await profiles.get()).toEqual(partner1);
    await profiles.delIf((user) => user.email === partner1.email);
    expect(await profiles.get()).toBeUndefined();
    expect(await profiles.isLatest(partner1.email)).toBe(false);
  });

  it('saves only the account that signed in last', async () => {
    await profiles.begin(partner1.email);
    await profiles.begin(partner.email);
    expect(await profiles.set(partner1)).toBe(false);
    expect(await profiles.set({ ...partner, email: 'Partner@example.com' })).toBe(true);
    // Signing the previous account out leaves the newer sign-in.
    await profiles.delIf((user) => user.email === partner1.email);
    expect(await profiles.isLatest(partner.email)).toBe(true);
  });

  it('replaces a profile only for the newest sign-in, and only the one named', async () => {
    await profiles.begin(partner1.email);
    await profiles.set(partner1);
    await profiles.begin(partner.email);
    expect(await profiles.replace(partner1.email, 'third@example.com')).toBe(false);
    expect(await profiles.replace('third@example.com', partner.email)).toBe(true);
    expect(await profiles.get()).toEqual(partner1);
    expect(await profiles.replace(partner1.email, partner.email)).toBe(true);
    expect(await profiles.get()).toBeUndefined();
  });

  it('records a conditional sign-in only if no other account has signed in or out since', async () => {
    await profiles.begin(partner1.email);
    const since = { record: await profiles.latest() };
    await profiles.begin('third@example.com');
    expect(await profiles.begin(partner.email, since)).toBe(false);
    expect(await profiles.isLatest('third@example.com')).toBe(true);
    // The same account signing in elsewhere is no conflict.
    expect(await profiles.begin('third@example.com', since)).toBe(true);

    await profiles.begin(partner1.email);
    const before = { record: await profiles.latest() };
    await profiles.delIf((user) => user.email === partner1.email);
    expect(await profiles.begin(partner.email, before)).toBe(false);
    expect(await profiles.begin(partner.email, { record: await profiles.latest() })).toBe(true);
  });
});
