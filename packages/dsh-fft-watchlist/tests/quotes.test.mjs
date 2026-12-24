import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aShareCode, createQuoteService, hkCode, usCode } from '../lib/quotes.js'

test('A-share symbols are extracted without confusing HK/US codes', () => {
  assert.equal(aShareCode('600519.XSHG'), '600519')
  assert.equal(aShareCode('000001.SZ'), '000001')
  assert.equal(aShareCode('510300.SH'), '510300')
  assert.equal(aShareCode('00700.HK'), undefined)
  assert.equal(aShareCode('NVDA.US'), undefined)
})

test('one filtered FTShare call feeds every visible A-share quote', async () => {
  const calls = []
  const service = createQuoteService({
    clock: () => 1_700_000_000_000,
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        return {
          ok: true,
          state: 'available',
          rows: [
            { symbol_id: '600519', name: '贵州茅台', close: 1500.5, change_rate: 0.0125, ts_millis: 1_700_000_000_000 },
            { symbol_id: '000001', name: '平安银行', close: 10.2, prev_close: 10, ts_millis: 1_700_000_000_000 },
          ],
        }
      },
    }),
  })
  const result = await service.fetchQuotes(['600519.XSHG', '000001.SZ', '600519.XSHG'])
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'ft_v1_daec_stocks')
  assert.equal(calls[0][1].filter, 'symbol_id IN ["600519", "000001"]')
  assert.deepEqual(result.quotes.map(quote => [quote.symbol, quote.price, quote.changePct]), [
    ['600519.XSHG', 1500.5, 1.25],
    ['000001.SZ', 10.2, 2],
  ])
})

test('quote cache is reused inside the TTL and bypassed on force', async () => {
  let calls = 0
  let now = 0
  const service = createQuoteService({
    ttlMs: 30_000,
    clock: () => now,
    getData: () => ({
      async call() {
        calls += 1
        return { ok: true, state: 'available', rows: [{ symbol_id: '600519', close: 10 + calls, change_rate: 0 }] }
      },
    }),
  })
  await service.fetchQuotes(['600519.XSHG'])
  now = 10_000
  assert.equal((await service.fetchQuotes(['600519.XSHG'])).cached, true)
  assert.equal(calls, 1)
  await service.fetchQuotes(['600519.XSHG'], { force: true })
  assert.equal(calls, 2)
})

test('provider failures are reported and a stale cached quote is kept', async () => {
  let fail = false
  const service = createQuoteService({
    clock: () => 0,
    ttlMs: 0,
    getData: () => ({
      async call() {
        if (fail) return { ok: false, state: 'failed', notice: { message: 'gateway down' }, rows: [] }
        return { ok: true, state: 'available', rows: [{ symbol_id: '600519', close: 10, change_rate: 1 }] }
      },
    }),
  })
  await service.fetchQuotes(['600519.XSHG'])
  fail = true
  const stale = await service.fetchQuotes(['600519.XSHG'])
  assert.equal(stale.ok, true)
  assert.equal(stale.stale, true)
  assert.equal(stale.quotes[0].price, 10)
  const unknown = await service.fetchQuotes(['INVALID'])
  assert.equal(unknown.ok, true)
  assert.deepEqual(unknown.quotes, [])
})

test('HK and US draw on their daily-history interfaces and compute change', async () => {
  assert.equal(hkCode('700.HK'), '00700.HK')
  assert.equal(hkCode('00700.HK'), '00700.HK')
  assert.equal(usCode('BRK.B.US'), 'BRK.B')
  const calls = []
  const service = createQuoteService({
    clock: () => 1_700_000_000_000,
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        if (name === 'ft_v2_hk_hk_candlesticks') {
          return { ok: true, state: 'available', rows: [
            { date: '2026-12-14', close: 100 },
            { date: '2026-12-15', close: 101 },
          ] }
        }
        return { ok: true, state: 'available', rows: [
          { date: '2026-12-14', close: 50 },
          { date: '2026-12-15', close: 55 },
        ] }
      },
    }),
  })
  const result = await service.fetchQuotes(['00700.HK', 'NVDA.US'])
  assert.equal(result.ok, true)
  assert.equal(calls.length, 2)
  assert.equal(calls[0][0], 'ft_v2_hk_hk_candlesticks')
  assert.equal(calls[0][1].trade_code, '00700.HK')
  assert.equal(calls[1][0], 'ft_v1_eastmoney_us_stock_daily_ohlc')
  assert.equal(calls[1][1].stock_code, 'NVDA')
  assert.deepEqual(result.quotes.map(quote => [quote.symbol, quote.price, quote.changePct, quote.daily]), [
    ['00700.HK', 101, 1, true],
    ['NVDA.US', 55, 10, true],
  ])
})
