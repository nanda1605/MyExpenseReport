// Everyone / Me / Partner (task 2.11). Pure. Who entered an entry is its `createdBy` email.
import type { Transaction } from './transaction';

export type MemberFilter = 'everyone' | 'me' | 'partner';

// As the server takes it: the same person whatever the case, or the spaces around it.
export const normaliseEmail = (email: string) => email.trim().toLowerCase();

export function filterByMember(txs: Transaction[], filter: MemberFilter, meEmail: string): Transaction[] {
  if (filter === 'everyone') return txs;
  const me = normaliseEmail(meEmail);
  return txs.filter((t) => (normaliseEmail(t.createdBy) === me) === (filter === 'me'));
}
