import { useSearchParams } from 'react-router-dom';
import type { MemberFilter } from '../domain/memberFilter';

// The chosen member lives in the address, beside the month.
export function useMemberFilter() {
  const [params, setParams] = useSearchParams();
  const value = params.get('member');
  const filter: MemberFilter = value === 'me' || value === 'partner' ? value : 'everyone';

  const setFilter = (next: MemberFilter) =>
    setParams(
      (previous) => {
        const changed = new URLSearchParams(previous);
        if (next === 'everyone') changed.delete('member');
        else changed.set('member', next);
        return changed;
      },
      { replace: true },
    );

  // For a screen that writes the whole address anew.
  const keepMember = (next: Record<string, string>): Record<string, string> =>
    filter === 'everyone' ? next : { ...next, member: filter };

  return { filter, setFilter, keepMember };
}
