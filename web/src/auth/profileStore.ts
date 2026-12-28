// The last verified profile, so the app opens offline, and whose sign-in is the newest on this
// device. Both live in the data store, so the queue can check them as it changes owner.
import type { KeyValueStore } from '../data/offlineQueue';
import type { User } from './useAuth';

export interface ProfileStore {
  get(): Promise<User | undefined>;
  // The record of the newest sign-in or sign-out, to pass to begin() as `since`.
  latest(): Promise<SignIn | undefined>;
  // Records whose sign-in is the newest, so other tabs can tell theirs is not. With `since`,
  // records nothing and returns false if another account has signed in or out after it was read.
  // Both happen in one transaction.
  begin(email: string, since?: Since): Promise<boolean>;
  // False once another account has started to sign in, or this one has signed out.
  isLatest(email: string): Promise<boolean>;
  // Saves only if isLatest, checked in the same transaction. Returns whether it saved.
  set(user: User): Promise<boolean>;
  // Removes the profile of the account `by` is replacing. Does nothing, and returns false, if
  // `by` is no longer the newest sign-in.
  replace(previous: string, by: string): Promise<boolean>;
  // Checks and deletes in one transaction, so another tab's profile and sign-in survive.
  delIf(matches: (account: Account) => boolean): Promise<void>;
}

type Account = Pick<User, 'email'>;
// The id tells two records for the same account apart.
export type SignIn = Account & { id: string };
// Which record there was at some earlier point, if any.
export type Since = { record: Pick<SignIn, 'id'> | undefined };

const PROFILE = 'profile';
export const SIGN_IN_KEY = 'signIn';
const record = (email: string): SignIn => ({ email, id: crypto.randomUUID() });

export const isFor = (account: Account | undefined, email: string) =>
  account?.email.toLowerCase() === email.toLowerCase();

// Whether `account` may still act on local data. With no record, nobody has signed in yet.
export const isCurrent = (signIn: unknown, account: string | undefined) =>
  !signIn || (account !== undefined && isFor(signIn as Account, account));

export function createProfileStore(store: KeyValueStore): ProfileStore {
  return {
    get: () => store.get<User>(PROFILE),
    latest: () => store.get<SignIn>(SIGN_IN_KEY),
    async begin(email, since) {
      let recorded = false;
      await store.transact([SIGN_IN_KEY], ([value]) => {
        const now = value as SignIn | undefined;
        recorded = !since || now?.id === since.record?.id || isFor(now, email);
        return recorded ? [[SIGN_IN_KEY, record(email)]] : [];
      });
      return recorded;
    },
    isLatest: async (email) => isFor(await store.get<Account>(SIGN_IN_KEY), email),
    async set(user) {
      let saved = false;
      await store.transact([SIGN_IN_KEY], ([signIn]) => {
        saved = isFor(signIn as Account | undefined, user.email);
        return saved ? [[PROFILE, user]] : [];
      });
      return saved;
    },
    async replace(previous, by) {
      let latest = false;
      await store.transact([SIGN_IN_KEY, PROFILE], ([signIn, profile]) => {
        latest = isFor(signIn as Account | undefined, by);
        return latest && isFor(profile as Account | undefined, previous) ? [[PROFILE, undefined]] : [];
      });
      return latest;
    },
    delIf: (matches) =>
      store.transact([PROFILE, SIGN_IN_KEY], ([profile, signIn]) => {
        const changes: [string, unknown][] = [];
        if (profile && matches(profile as Account)) changes.push([PROFILE, undefined]);
        // A sign-out leaves a record: unlike a missing one, it matches no account.
        if (signIn && matches(signIn as Account)) changes.push([SIGN_IN_KEY, record('')]);
        return changes;
      }),
  };
}
