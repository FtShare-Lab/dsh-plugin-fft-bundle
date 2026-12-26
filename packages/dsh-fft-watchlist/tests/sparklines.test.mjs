import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSparklineService } from '../lib/sparklines.js'

const NOW = 1_700_000_000_000
const SYMBOLS = ['600000.SH', '600001.SH', '600002.SH', '600003.SH', '600004.SH']

function dailyRows(base) {
  return Array.from({ length: 4 }, (_, index) => ({
    ts_millis: Date.UTC(2026, 11, 10 + index),
    close: String(base + index),
  }))
}

test('every tier uses v1 daily candlesticks and never calls v4 intraday', async () => {
  const calls = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'paid-key',
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        assert.equal(name, 'ft_v1_stock_candlesticks')
        return { ok: true, state: 'available', rows: dailyRows(100) }
      },
    }),
  })
  const result = await service.fetchSparklines(['600519.XSHG', '000001.SZ', '00700.HK'])
  assert.equal(result.ok, true)
  assert.equal(result.mode, 'daily')
  assert.equal(result.tier, 'keyed')
  assert.equal(calls.length, 2)
  assert.ok(calls.every(([name]) => name !== 'ft_v4_stock_realtime_minute_kline'))
  assert.equal(calls[0][1].symbol, '600519.XSHG')
  assert.equal(calls[0][1].interval_unit, 'Day')
  assert.equal(calls[0][1].adjust_kind, 'forward')
  assert.equal(calls[0][1].limit, 20)
  assert.deepEqual(result.sparklines.map(line => [line.symbol, line.kind, line.label, line.points.length]), [
    ['600519.XSHG', 'daily', '日线', 4],
    ['000001.SZ', 'daily', '日线', 4],
  ])
  assert.ok(result.sparklines.every(line => line.source === 'ft_v1_stock_candlesticks' && line.changePct > 0))
  assert.deepEqual(result.sparklines.map(line => line.dates), [['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'], ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']])
})

test('anonymous visitors load three new dailies per request and lazy-load deferred symbols', async () => {
  const calls = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => undefined,
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        return { ok: true, state: 'available', rows: dailyRows(100 + calls.length) }
      },
    }),
  })
  const first = await service.fetchSparklines(SYMBOLS)
  assert.equal(first.tier, 'anonymous')
  assert.equal(first.sparklines.length, 3)
  assert.ok(first.sparklines.every(line => line.kind === 'daily' && line.label === '日线'))
  assert.deepEqual(first.attempted, SYMBOLS.slice(0, 3))
  assert.deepEqual(first.deferred, SYMBOLS.slice(3))
  assert.equal(calls.length, 3)
  const second = await service.fetchSparklines(SYMBOLS)
  assert.equal(second.sparklines.length, 5)
  assert.deepEqual(second.deferred, [])
  assert.equal(calls.length, 5)
  const third = await service.fetchSparklines(SYMBOLS)
  assert.equal(third.sparklines.length, 5)
  assert.equal(calls.length, 5)
})

test('keyed users receive their whole visible batch of daily sparklines without the three-item cap', async () => {
  const calls = []
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'free-key',
    getData: () => ({
      async call(name) {
        assert.equal(name, 'ft_v1_stock_candlesticks')
        calls.push(name)
        return { ok: true, state: 'available', rows: dailyRows(20 + calls.length) }
      },
    }),
  })
  const first = await service.fetchSparklines(SYMBOLS)
  assert.equal(first.tier, 'keyed')
  assert.equal(first.sparklines.length, 5)
  assert.deepEqual(first.attempted, SYMBOLS)
  assert.deepEqual(first.deferred, [])
  assert.equal(calls.length, 5)
  const second = await service.fetchSparklines(SYMBOLS)
  assert.equal(second.sparklines.length, 5)
  assert.equal(calls.length, 5)
})

test('keyed daily budget is only a defensive daily cap and cached entries survive later requests', async () => {
  let dailyCalls = 0
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => 'free-key',
    maxKeyedNewPerRequest: 20,
    maxKeyedNewPerDay: 4,
    getData: () => ({
      async call() {
        dailyCalls += 1
        return { ok: true, state: 'available', rows: dailyRows(10 + dailyCalls) }
      },
    }),
  })
  const first = await service.fetchSparklines(SYMBOLS)
  assert.equal(first.sparklines.length, 4)
  assert.equal(dailyCalls, 4)
  const second = await service.fetchSparklines(SYMBOLS.slice(3))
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

test('missing Key returns key_required without latching symbols or caching an empty day', async () => {
  const calls = []
  let block = true
  const service = createSparklineService({
    clock: () => NOW,
    resolveKey: () => undefined,
    getData: () => ({
      async call(name, args) {
        calls.push(args.symbol)
        if (block) return { ok: false, state: 'denied', rows: [], notice: { code: 'FTSHARE_KEY_REQUIRED', message: '需要 FtShare Key，请在设置页配置后继续。' } }
        return { ok: true, state: 'available', rows: dailyRows(100) }
      },
    }),
  })
  const denied = await service.fetchSparklines(SYMBOLS)
  assert.equal(denied.ok, false)
  assert.equal(denied.error, 'key_required')
  assert.equal(denied.reason, 'key_required')
  assert.deepEqual(denied.sparklines, [])
  assert.deepEqual(denied.attempted, [], 'denied symbols must not be reported as attempted')
  assert.deepEqual(denied.deferred, SYMBOLS)
  assert.equal(calls.length, 1, 'stop after the first local denial')
  block = false
  const recovered = await service.fetchSparklines(SYMBOLS.slice(0, 3))
  assert.equal(recovered.ok, true)
  assert.equal(recovered.sparklines.length, 3)
  assert.deepEqual(recovered.attempted, SYMBOLS.slice(0, 3))
  assert.equal(calls.length, 4)
})
