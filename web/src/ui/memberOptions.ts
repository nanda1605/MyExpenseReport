import type { MemberFilter } from '../domain/memberFilter';

export const MEMBER_OPTIONS: { value: MemberFilter; label: string }[] = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'me', label: 'Me' },
  { value: 'partner', label: 'Partner' },
];

export const memberLabel = (filter: MemberFilter) => MEMBER_OPTIONS.find((o) => o.value === filter)!.label;
