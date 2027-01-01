const { Shares } = require('./shares.js');
const { Router } = require('./router.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const SHARE = 'share-00000001';
const ctx = { user: { email: 'partner1@example.com' } };

const security = (change) => ({ id: SHARE, name: 'Sample ETF', type: 'etf', ticker: 'AMS:TEST', currency: 'EUR', manualPrice: null, ...change });
const trade = (change) => ({
  id: 'trade-00000001', date: '2026-03-01', securityId: SHARE, kind: 'buy', quantity: 10, price: 20,
  feeCents: 99, totalCents: 20099, account: 'Partner 1', ...change,
});
const sale = (change) => trade({ id: 'trade-00000002', date: '2026-04-01', kind: 'sell', quantity: 4, totalCents: 7901, ...change });

function setup() {
  const world = lockedRepo();
  const handlers = Shares.makeShareHandlers({ repo: world.repo, lock: world.lock, errors: Router.errors, now: () => '2026-05-01T10:00:00.000Z' });
  return { ...world, handlers, quoteCell: () => world.store.read('Securities', 2, 7, 1, 1)[0][0] };
}

describe('saveSecurity', () => {
  it('writes the price formula for the ticker', () => {
    const { handlers, quoteCell } = setup();
    handlers.saveSecurity(security());
    expect(quoteCell()).toBe('=IFERROR(GOOGLEFINANCE("AMS:TEST"), "")');
  });

  it('converts a USD price, and keeps one row on a second save', () => {
    const { handlers, quoteCell, stored } = setup();
    handlers.saveSecurity(security());
    handlers.saveSecurity(security({ ticker: 'LON:TEST', currency: 'USD' }));
    expect(quoteCell()).toBe('=IFERROR(GOOGLEFINANCE("LON:TEST")*GOOGLEFINANCE("CURRENCY:USDEUR"), "")');
    expect(stored('Securities')).toHaveLength(1);
  });

  it('writes no formula without a ticker', () => {
    const { handlers, quoteCell } = setup();
    handlers.saveSecurity(security({ ticker: '', manualPrice: 64.5 }));
    expect(quoteCell()).toBe('');
    expect(handlers.listShares().securities[0]).toMatchObject({ manualPrice: 64.5, quote: null });
  });

  it.each(['ETR:SAP")+IMPORTDATA("x', 'sap', '=1', 'ETR: SAP'])('refuses the ticker %s', (ticker) => {
    const { handlers, stored } = setup();
    expect(thrownCode(() => handlers.saveSecurity(security({ ticker })))).toBe('VALIDATION');
    expect(stored('Securities')).toEqual([]);
  });

  it('lists a price that is not a number as none', () => {
    const { handlers, store } = setup();
    handlers.saveSecurity(security());
    store.write('Securities', 2, 7, [['#N/A']]);
    expect(handlers.listShares().securities[0].quote).toBeNull();
    store.write('Securities', 2, 7, [[118.25]]);
    expect(handlers.listShares().securities[0].quote).toBe(118.25);
  });
});

describe('saveTrade', () => {
  const ready = () => {
    const world = setup();
    world.handlers.saveSecurity(security());
    return world;
  };

  it('saves under the id sent, so a retry adds nothing', () => {
    const { handlers, stored } = ready();
    handlers.saveTrade(trade(), ctx);
    handlers.saveTrade(trade(), ctx);
    expect(stored('ShareTrades')).toHaveLength(1);
    expect(stored('ShareTrades')[0]).toMatchObject({ createdBy: 'partner1@example.com', totalCents: 20099 });
  });

  it('refuses a sale of more than the account holds at that date', () => {
    const { handlers } = ready();
    handlers.saveTrade(trade(), ctx);
    expect(thrownCode(() => handlers.saveTrade(sale({ quantity: 11 }), ctx))).toBe('VALIDATION');
    expect(thrownCode(() => handlers.saveTrade(sale({ date: '2026-02-01' }), ctx))).toBe('VALIDATION');
    expect(thrownCode(() => handlers.saveTrade(sale({ account: 'Partner 2' }), ctx))).toBe('VALIDATION');
    expect(handlers.saveTrade(sale({ date: '2026-03-01' }), ctx).quantity).toBe(4);
  });

  it('refuses to oversell by one millionth', () => {
    const { handlers } = ready();
    handlers.saveTrade(trade({ quantity: 0.001 }), ctx);
    expect(thrownCode(() => handlers.saveTrade(sale({ quantity: 0.001001 }), ctx))).toBe('VALIDATION');
    expect(handlers.saveTrade(sale({ quantity: 0.001 }), ctx).quantity).toBe(0.001);
  });

  it('keeps six decimals of a quantity, and refuses less than a millionth', () => {
    const { handlers } = ready();
    expect(handlers.saveTrade(trade({ quantity: 0.1234564 }), ctx).quantity).toBe(0.123456);
    expect(thrownCode(() => handlers.saveTrade(trade({ quantity: 0.0000004 }), ctx))).toBe('VALIDATION');
  });

  it('refuses to delete or move a purchase a sale depends on', () => {
    const { handlers } = ready();
    handlers.saveTrade(trade(), ctx);
    handlers.saveTrade(sale(), ctx);
    expect(thrownCode(() => handlers.deleteTrade({ id: 'trade-00000001' }))).toBe('VALIDATION');
    expect(thrownCode(() => handlers.saveTrade(trade({ account: 'Partner 2' }), ctx))).toBe('VALIDATION');
    handlers.deleteTrade({ id: 'trade-00000002' });
    handlers.deleteTrade({ id: 'trade-00000001' });
    expect(handlers.listShares().trades).toEqual([]);
  });

  it.each([
    ['an unknown share', { securityId: 'share-99999999' }],
    ['a zero quantity', { quantity: 0 }],
    ['a quantity as text', { quantity: '3' }],
    ['a total in fractions of a cent', { totalCents: 10.5 }],
    ['a date that does not exist', { date: '2026-02-30' }],
    ['a blank account', { account: ' ' }],
    ['another type', { kind: 'savings' }],
  ])('rejects %s', (_, change) => {
    const { handlers, stored } = ready();
    expect(thrownCode(() => handlers.saveTrade(trade(change), ctx))).toBe('VALIDATION');
    expect(stored('ShareTrades')).toEqual([]);
  });

  it('returns the money as cents', () => {
    const { handlers } = ready();
    handlers.saveTrade(trade({ quantity: 0.689, price: 101.57, totalCents: 7000 }), ctx);
    expect(handlers.listShares().trades[0]).toMatchObject({ quantity: 0.689, price: 101.57, feeCents: 99, totalCents: 7000 });
  });
});
