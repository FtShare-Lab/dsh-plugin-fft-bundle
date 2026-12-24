import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSparklineService } from '../lib/sparklines.js'

const NOW = 1_700_000_000_000

function dailyRows(base) {
  return Array.from({ length: 4 }, (_, index) => ({
    ts_millis: Date.UTC(2026, 11, 10 + index),
    close: String(base + index),
  }))
}

test('v4-capable keys fetch one intraday batch for all requested A shares', async () => {
  const calls = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'paid-key',
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        return {
          ok: true,
          state: 'available',
          rows: [
            { symbol: '600519.SH', ts_millis: NOW - 180_000, close: '1500.1' },
            { symbol: '000001.SZ', ts_millis: NOW - 180_000, close: '10.1' },
            { symbol: '600519.SH', ts_millis: NOW - 120_000, close: '1502.4' },
            { symbol: '000001.SZ', ts_millis: NOW - 120_000, close: '10.2' },
            { symbol: '600519.SH', ts_millis: NOW - 60_000, close: '1501.8' },
            { symbol: '000001.SZ', ts_millis: NOW - 60_000, close: '10.05' },
          ],
        }
      },
    }),
  })
  const result = await service.fetchSparklines(['600519.XSHG', '000001.SZ', '600519.XSHG', '00700.HK'])
  assert.equal(result.ok, true)
  assert.equal(result.mode, 'intraday')
  assert.equal(result.tier, 'keyed')
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'ft_v4_stock_realtime_minute_kline')
  assert.deepEqual(calls[0][1], { symbols: ['600519.XSHG', '000001.SZ'] })
  assert.deepEqual(result.sparklines.map(line => [line.symbol, line.kind, line.label, line.points]), [
    ['600519.XSHG', 'intraday', '分时', [1500.1, 1502.4, 1501.8]],
    ['000001.SZ', 'intraday', '分时', [10.1, 10.2, 10.05]],
  ])
  assert.deepEqual(result.deferred, [])
})

test('v4 minute requests are chunked by five so the gateway does not silently drop later symbols', async () => {
  const batches = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'paid-key',
    getData: () => ({
      async call(name, args) {
        assert.equal(name, 'ft_v4_stock_realtime_minute_kline')
        batches.push(args.symbols)
        return {
          ok: true,
          state: 'available',
          rows: args.symbols.flatMap((symbol, index) => [
            { symbol, ts_millis: NOW - 120_000, close: 10 + index },
            { symbol, ts_millis: NOW - 60_000, close: 10.1 + index },
          ]),
        }
      },
    }),
  })
  const symbols = ['002060.XSHE', '600025.XSHG', '600292.XSHG', '600106.XSHG', '601669.XSHG', '000027.XSHE']
  const result = await service.fetchSparklines(symbols)
  assert.equal(result.mode, 'intraday')
  assert.deepEqual(batches, [symbols.slice(0, 5), symbols.slice(5)])
  assert.deepEqual(result.sparklines.map(line => line.symbol).sort(), symbols.slice().sort())
  assert.deepEqual(result.attempted, symbols)
  assert.deepEqual(result.deferred, [])
})

test('anonymous callers never probe v4, fetch at most three new dailies per request and lazy-load the rest', async () => {
  const calls = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => undefined,
    maxAnonymousNewPerRequest: 3,
    maxAnonymousNewPerDay: 20,
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        assert.equal(name, 'ft_v1_stock_candlesticks')
        assert.equal(args.interval_unit, 'Day')
        assert.equal(args.adjust_kind, 'forward')
        return { ok: true, state: 'available', rows: dailyRows(100 + calls.length) }
      },
    }),
  })
  const symbols = ['600000.SH', '600001.SH', '600002.SH', '600003.SH', '600004.SH']
  const first = await service.fetchSparklines(symbols)
  assert.equal(first.ok, true)
  assert.equal(first.mode, 'daily')
  assert.equal(first.tier, 'anonymous')
  assert.equal(first.sparklines.length, 3)
  assert.ok(first.sparklines.every(line => line.kind === 'daily' && line.label === '日线' && line.points.length === 4))
  assert.ok(first.sparklines[0].changePct > 0)
  assert.deepEqual(first.attempted, symbols.slice(0, 3))
  assert.deepEqual(first.deferred, symbols.slice(3))
  assert.equal(calls.filter(([name]) => name === 'ft_v4_stock_realtime_minute_kline').length, 0)
  assert.equal(calls.filter(([name]) => name === 'ft_v1_stock_candlesticks').length, 3)

  const second = await service.fetchSparklines(symbols)
  assert.equal(second.mode, 'daily')
  assert.equal(second.sparklines.length, 5)
  assert.deepEqual(second.deferred, [])
  assert.equal(calls.filter(([name]) => name === 'ft_v4_stock_realtime_minute_kline').length, 0)
  assert.equal(calls.filter(([name]) => name === 'ft_v1_stock_candlesticks').length, 5)

  const third = await service.fetchSparklines(symbols)
  assert.equal(third.sparklines.length, 5)
  assert.equal(calls.filter(([name]) => name === 'ft_v1_stock_candlesticks').length, 5)
})

test('a saved free key gets its whole visible batch of daily sparklines without the anonymous three-item cap', async () => {
  const calls = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'free-key',
    getData: () => ({
      async call(name) {
        calls.push(name)
        if (name === 'ft_v4_stock_realtime_minute_kline') return { ok: false, state: 'denied', rows: [], notice: { code: '403', message: '订阅未开通该接口' } }
        return { ok: true, state: 'available', rows: dailyRows(20 + calls.length) }
      },
    }),
  })
  const symbols = ['600000.SH', '600001.SH', '600002.SH', '600003.SH', '600004.SH']
  const first = await service.fetchSparklines(symbols)
  assert.equal(first.ok, true)
  assert.equal(first.mode, 'daily')
  assert.equal(first.tier, 'keyed')
  assert.equal(first.sparklines.length, 5)
  assert.deepEqual(first.attempted, symbols)
  assert.deepEqual(first.deferred, [])
  assert.equal(calls.filter(name => name === 'ft_v4_stock_realtime_minute_kline').length, 1)
  assert.equal(calls.filter(name => name === 'ft_v1_stock_candlesticks').length, 5)
  const second = await service.fetchSparklines(symbols)
  assert.equal(second.sparklines.length, 5)
  assert.equal(calls.filter(name => name === 'ft_v4_stock_realtime_minute_kline').length, 1)
  assert.equal(calls.filter(name => name === 'ft_v1_stock_candlesticks').length, 5)
})

test('keyed daily budget is only a defensive daily cap and cached entries survive later requests', async () => {
  let dailyCalls = 0
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'free-key',
    maxKeyedNewPerRequest: 20,
    maxKeyedNewPerDay: 4,
    getData: () => ({
      async call(name) {
        if (name === 'ft_v4_stock_realtime_minute_kline') return { ok: false, state: 'denied', rows: [] }
        dailyCalls += 1
        return { ok: true, state: 'available', rows: dailyRows(10 + dailyCalls) }
      },
    }),
  })
  const symbols = ['600000.SH', '600001.SH', '600002.SH', '600003.SH', '600004.SH']
  const first = await service.fetchSparklines(symbols)
  assert.equal(first.sparklines.length, 4)
  const second = await service.fetchSparklines(symbols.slice(3))
  assert.equal(second.sparklines.length, 1)
  assert.equal(second.deferred.length, 0)
  assert.equal(dailyCalls, 4)
  const third = await service.fetchSparklines(['600004.SH'])
  assert.equal(third.sparklines.length, 0)
  assert.equal(dailyCalls, 4)
  const fourth = await service.fetchSparklines(['600000.SH', '600002.SH'])
  assert.equal(fourth.sparklines.length, 2)
  assert.equal(dailyCalls, 4)
})
