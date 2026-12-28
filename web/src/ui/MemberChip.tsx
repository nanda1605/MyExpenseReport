import { useMembers } from '../data/useReferenceData';
import { normaliseEmail } from '../domain/memberFilter';

const UNKNOWN_COLOR = '#94a3b8';

// Who entered something: their colour, and their name so that colour is not the only sign.
// `name` is the one stored with the entry, for a person the list does not hold.
export function MemberChip({ email, name }: { email: string; name: string }) {
  const { data } = useMembers();
  const member = data?.find((m) => normaliseEmail(m.email) === normaliseEmail(email));

  return (
    <span className="inline-flex max-w-full items-center gap-1 text-sm text-muted">
      <span
        data-testid="member-dot"
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: member?.color || UNKNOWN_COLOR }}
      />
      <span className="truncate">{member?.displayName || name || email.split('@')[0]}</span>
    </span>
  );
}
