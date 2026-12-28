import { useEffect, useState } from 'react';

type Check = (pattern: string, isRegex: boolean) => boolean;

// Whether the importer can run a pattern. The regex engine is large, so it is loaded when first
// needed. Null until then, or if it cannot be loaded: the server checks with the same engine.
export function usePatternCheck(): Check | null {
  const [check, setCheck] = useState<Check | null>(null);

  useEffect(() => {
    void import('../../domain/rules').then(
      ({ isUsableRule }) =>
        setCheck(() => (pattern: string, isRegex: boolean) => isUsableRule({ id: '', category: '-', order: 0, pattern, isRegex })),
      () => {},
    );
  }, []);

  return check;
}
