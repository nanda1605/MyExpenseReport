// Auto-categorisation rules (task 4.2). Pure.
import { RE2JS } from 're2js';
import type { Rule } from './types';

type Matcher = (note: string) => boolean;

// null for a rule that cannot be applied: blank, without a category, or a broken regex.
function matcherFor({ pattern, category, isRegex }: Rule): Matcher | null {
  if (pattern.trim() === '' || category.trim() === '') return null;
  if (!isRegex) {
    const text = pattern.toLowerCase();
    return (note) => note.toLowerCase().includes(text);
  }
  // RE2 runs in linear time, so no saved pattern can freeze an import. It has no lookarounds or
  // backreferences: a pattern using them is skipped, and the rules form must refuse it (4.2b).
  try {
    const regex = RE2JS.compile(pattern, RE2JS.CASE_INSENSITIVE);
    return (note) => regex.test(note);
  } catch {
    return null;
  }
}

// False for a rule applyRules skips.
export const isUsableRule = (rule: Rule): boolean => matcherFor(rule) !== null;

// Compiles the rules once, for many notes. Gives the category id of the first rule, by `order`,
// that matches.
export function makeCategoriser(rules: Rule[]): (note: string) => string | null {
  const usable = [...rules]
    .sort((a, b) => a.order - b.order)
    .flatMap((rule) => {
      const matches = matcherFor(rule);
      return matches ? [{ matches, category: rule.category }] : [];
    });
  return (note) => usable.find((rule) => rule.matches(note))?.category ?? null;
}

export const applyRules = (note: string, rules: Rule[]): string | null => makeCategoriser(rules)(note);
