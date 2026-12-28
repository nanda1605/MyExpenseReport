import { applyRules, isUsableRule } from './rules';
import type { Rule } from './types';

const rule = (pattern: string, category: string, over: Partial<Rule> = {}): Rule => ({
  id: `rule-${pattern}-${category}`,
  pattern,
  category,
  order: 0,
  isRegex: false,
  ...over,
});

// The rules screen marks the ones that are skipped, so the user can correct them.
describe('isUsableRule', () => {
  it('is false for a rule the importer would skip', () => {
    expect(isUsableRule(rule('LIDL(?= Berlin)', 'x', { isRegex: true }))).toBe(false);
    expect(isUsableRule(rule('LIDL(?= Berlin)', 'x'))).toBe(true);
    expect(isUsableRule(rule('^lidl', 'x', { isRegex: true }))).toBe(true);
  });
});

describe('applyRules', () => {
  it('returns the category of a rule whose text is in the note, whatever the case', () => {
    expect(applyRules('LIDL SAGT DANKE Berlin', [rule('lidl', 'groceries')])).toBe('groceries');
    expect(applyRules('bäckerei müller', [rule('BÄCKEREI', 'food')])).toBe('food');
  });

  it('returns null when nothing matches or there are no rules', () => {
    expect(applyRules('REWE', [rule('lidl', 'groceries')])).toBeNull();
    expect(applyRules('REWE', [])).toBeNull();
  });

  it('takes the first match in order, not in the list, and leaves the list as it was', () => {
    const rules = [rule('amazon', 'shopping', { order: 2 }), rule('prime', 'subscriptions', { order: 1 })];
    const before = [...rules];
    expect(applyRules('AMAZON PRIME', rules)).toBe('subscriptions');
    expect(rules).toEqual(before);
  });

  it('keeps the listed sequence for rules with the same order', () => {
    expect(applyRules('amazon prime', [rule('prime', 'first'), rule('amazon', 'second')])).toBe('first');
  });

  it('reads a pattern as plain text unless it is flagged as a regex', () => {
    expect(applyRules('Lidl', [rule('L.dl', 'x')])).toBeNull();
    expect(applyRules('Shop (A+B)', [rule('(a+b)', 'x')])).toBe('x');
  });

  it('matches a flagged regex, whatever the case', () => {
    const rules = [rule('^(rewe|lidl)\\b', 'groceries', { isRegex: true })];
    expect(applyRules('LIDL Berlin', rules)).toBe('groceries');
    expect(applyRules('Kauf bei Lidl', rules)).toBeNull();
    expect(applyRules('Bäckerei', [rule('^BÄCK', 'food', { isRegex: true })])).toBe('food');
  });

  // A backtracking engine needs 2^28 steps here and freezes the import.
  it('stays fast on a regex that would backtrack without end', () => {
    const started = performance.now();
    expect(applyRules(`${'a'.repeat(28)}!`, [rule('(a+)+$', 'x', { isRegex: true })])).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('skips an invalid regex and carries on with the next rule', () => {
    const rules = [rule('(lidl', 'bad', { isRegex: true }), rule('lidl', 'groceries', { order: 1 })];
    expect(applyRules('LIDL', rules)).toBe('groceries');
  });

  // The server refuses these, but the Sheet can be edited by hand.
  it.each([
    ['a blank pattern, which would match every note', rule('  ', 'x')],
    ['an empty regex, which would match every note', rule('', 'x', { isRegex: true })],
    ['no category', rule('lidl', '')],
    ['a category of only spaces', rule('lidl', '   ')],
  ])('skips a rule with %s', (_, broken) => {
    expect(applyRules('LIDL  Berlin', [broken, rule('lidl', 'groceries', { order: 1 })])).toBe('groceries');
  });
});
