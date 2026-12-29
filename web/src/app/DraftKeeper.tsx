import { type ReactNode, useRef } from 'react';
import { DraftsContext } from './drafts';

export function DraftKeeper({ children }: { children: ReactNode }) {
  const drafts = useRef(new Map<string, unknown>());
  return <DraftsContext.Provider value={drafts}>{children}</DraftsContext.Provider>;
}
