const { Rules } = require('./rules.js');
const { Router } = require('./router.js');
const { RE2JS } = require('./re2.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const GENERATED = '99999999-9999-4999-8999-999999999999';

const rule = (overrides) => ({ id: ID, pattern: 'LIDL', category: 'groceries', order: 0, isRegex: false, ...overrides });

function setup() {
  const world = lockedRepo();
  world.seed('Categories', [{ id: 'groceries', name: 'Groceries' }, { id: 'food', name: 'Food' }]);
  const handlers = Rules.makeRuleHandlers({ repo: world.repo, lock: world.lock, errors: Router.errors, newId: () => GENERATED, RE2JS });
  return { ...world, handlers, rows: () => world.stored('Rules') };
}

describe('listRules', () => {
  it('returns the rules in order, without deleted rows or rows without an id', () => {
    const { handlers, seed } = setup();
    seed('Rules', [rule({ order: 2 }), rule({ id: OTHER, order: 1 }), rule({ id: 'deleted-1', deleted: true }), { pattern: 'x' }]);
    expect(handlers.listRules()).toEqual([rule({ id: OTHER, order: 1 }), rule({ order: 2 })]);
  });

  it('gives a blank order the value 0', () => {
    const { handlers, seed } = setup();
    seed('Rules', [{ id: ID, pattern: 'LIDL', category: 'groceries' }]);
    expect(handlers.listRules()).toEqual([rule()]);
  });
});

describe('saveRule', () => {
  it('creates a rule with a generated id, after the last one', () => {
    const { handlers, seed, rows, log } = setup();
    seed('Rules', [rule({ order: 4 })]);
    const saved = handlers.saveRule({ pattern: 'ALDI', category: 'groceries' });
    expect(saved).toEqual(rule({ id: GENERATED, pattern: 'ALDI', order: 5 }));
    expect(rows().at(-1)).toEqual({ ...saved, deleted: false });
    expect(log).toEqual(['lock 30000', 'release']);
  });

  it('uses the id the client sends, so a retried create adds one rule', () => {
    const { handlers, rows } = setup();
    handlers.saveRule(rule());
    handlers.saveRule(rule());
    expect(rows()).toHaveLength(1);
  });

  it('changes only the fields sent', () => {
    const { handlers, rows } = setup();
    handlers.saveRule(rule());
    handlers.saveRule({ id: ID, order: 7 });
    handlers.saveRule({ id: ID, category: 'food' });
    expect(rows()).toEqual([{ ...rule({ order: 7, category: 'food' }), deleted: false }]);
  });

  // JavaScript accepts these, but the importer's engine cannot run them.
  it.each(['LIDL(?= Berlin)', '(?<!x)LIDL', '(a)\\1'])('refuses the regular expression %s', (pattern) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveRule({ pattern, category: 'groceries', isRegex: true }))).toBe('VALIDATION');
    expect(rows()).toEqual([]);
  });

  // Saved before the check was tightened. It can still be moved, and has to be fixed when edited.
  it('reorders a rule with an unsupported pattern, but refuses to save another one', () => {
    const { handlers, seed } = setup();
    seed('Rules', [rule({ pattern: 'a(?=b)', isRegex: true })]);
    expect(handlers.saveRule(rule({ pattern: 'a(?=b)', isRegex: true, order: 3 })).order).toBe(3);
    expect(thrownCode(() => handlers.saveRule({ id: ID, pattern: 'a(?!b)' }))).toBe('VALIDATION');
    expect(handlers.saveRule({ id: ID, pattern: 'ab' }).pattern).toBe('ab');
  });

  it('saves a regular expression', () => {
    expect(setup().handlers.saveRule(rule({ pattern: '^LIDL|^ALDI', isRegex: true })).isRegex).toBe(true);
  });

  it.each([
    ['no pattern', { pattern: undefined }],
    ['a blank pattern', { pattern: '  ' }],
    ['an over-long pattern', { pattern: 'x'.repeat(201) }],
    ['a broken regular expression', { pattern: '(', isRegex: true }],
    ['no category', { category: undefined }],
    ['an unknown category', { category: 'nope' }],
    ['a negative order', { order: -1 }],
    ['isRegex that is not true or false', { isRegex: 'yes' }],
    ['a malformed id', { id: '=A1' }],
  ])('rejects %s', (_, overrides) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveRule(rule(overrides)))).toBe('VALIDATION');
    expect(rows()).toEqual([]);
  });

  it('checks the pattern again when a plain rule is turned into a regular expression', () => {
    const { handlers } = setup();
    handlers.saveRule(rule({ pattern: '(' }));
    expect(thrownCode(() => handlers.saveRule({ id: ID, isRegex: true }))).toBe('VALIDATION');
  });

  it('answers NOT_FOUND when changing a deleted rule', () => {
    const { handlers } = setup();
    handlers.saveRule(rule());
    handlers.deleteRule({ id: ID });
    expect(thrownCode(() => handlers.saveRule({ id: ID, order: 1 }))).toBe('NOT_FOUND');
  });

  it.each([undefined, null, 'text', []])('rejects the payload %j', (payload) => {
    expect(thrownCode(() => setup().handlers.saveRule(payload))).toBe('VALIDATION');
  });
});

describe('deleteRule', () => {
  it('marks the rule deleted and keeps the row', () => {
    const { handlers, rows } = setup();
    handlers.saveRule(rule());
    expect(handlers.deleteRule({ id: ID })).toEqual(rule());
    expect(rows()).toEqual([{ ...rule(), deleted: true }]);
    expect(handlers.listRules()).toEqual([]);
  });

  it('succeeds again on a retry, and answers NOT_FOUND for an unknown id', () => {
    const { handlers } = setup();
    handlers.saveRule(rule());
    handlers.deleteRule({ id: ID });
    expect(handlers.deleteRule({ id: ID })).toEqual(rule());
    expect(thrownCode(() => handlers.deleteRule({ id: OTHER }))).toBe('NOT_FOUND');
    expect(thrownCode(() => handlers.deleteRule({}))).toBe('VALIDATION');
  });
});

describe('reorderRules', () => {
  // A deleted row and a cleared one lie between those being moved.
  function scattered() {
    const world = setup();
    world.seed('Rules', [
      rule({ order: 0 }),
      rule({ id: 'deleted-1', order: 1, deleted: true }),
      {},
      rule({ id: OTHER, pattern: 'ALDI', order: 2 }),
    ]);
    const write = vi.spyOn(world.store, 'write');
    return { ...world, write };
  }
  const orders = (rows) => Object.fromEntries(rows().filter((r) => r.id !== '').map((r) => [r.id, r.order]));

  it('numbers the rules as listed, in a single write', () => {
    const { handlers, rows, write, log } = scattered();
    const result = handlers.reorderRules({ ids: [OTHER, ID] });
    expect(result.map((r) => [r.id, r.order])).toEqual([[OTHER, 0], [ID, 1]]);
    expect(orders(rows)).toEqual({ [OTHER]: 0, [ID]: 1, 'deleted-1': 1 });
    expect(write).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['lock 30000', 'release']);
  });

  it.each([
    ['nothing', undefined],
    ['no ids', { ids: [] }],
    ['a repeated id', { ids: [ID, ID] }],
    ['an unknown id', { ids: [ID, 'nope'] }],
    ['a deleted rule', { ids: [ID, 'deleted-1'] }],
    ['an empty id', { ids: [ID, ''] }],
    // For example a list from before the partner added a rule: its number would clash.
    ['a list without one of the rules', { ids: [OTHER] }],
  ])('refuses %s, writing nothing', (_name, payload) => {
    const { handlers, write } = scattered();
    expect(thrownCode(() => handlers.reorderRules(payload))).toBe('VALIDATION');
    expect(write).not.toHaveBeenCalled();
  });
});
