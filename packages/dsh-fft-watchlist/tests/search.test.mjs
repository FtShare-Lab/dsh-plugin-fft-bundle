import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSearchService, normalizeSearchSymbol } from '../lib/search.js'

test('search symbols normalize common exchange suffixes', () => {
  assert.equal(normalizeSearchSymbol('600519.SH'), '600519.XSHG')
  assert.equal(normalizeSearchSymbol('000001.sz'), '000001.XSHE')
  assert.equal(normalizeSearchSymbol('00700.HK'), '00700.HK')
  assert.equal(normalizeSearchSymbol('NVDA.NASDAQ'), 'NVDA.US')
})

test('search forwards the query to FTShare and deduplicates identity hits', async () => {
  const calls = []
  const service = createSearchService({
    clock: () => 1_700_000_000_000,
    getData: () => ({
      async call(name, args) {
        calls.push([name, args])
        return {
          ok: true,
          state: 'available',
          rows: [
            { symbol: '600519.SH', name: '贵州茅台' },
            { symbol: '600519.XSHG', name: '贵州茅台' },
            { symbol: '000001.SZ', name: '平安银行' },
          ],
        }
      },
    }),
  })
  const result = await service.search('茅台')
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['ft_v1_search', { query: '茅台', limit: 10 }])
  assert.deepEqual(result.results, [
    { symbol: '600519.XSHG', name: '贵州茅台' },
    { symbol: '000001.XSHE', name: '平安银行' },
  ])
})

test('search cache avoids repeat provider calls and failure is explicit', async () => {
  let calls = 0
  const service = createSearchService({
    clock: () => 0,
    ttlMs: 30_000,
    getData: () => ({
      async call() {
        calls += 1
        return { ok: true, state: 'available', rows: [{ symbol: '600519.XSHG', name: '贵州茅台' }] }
      },
    }),
  })
  await service.search('600519')
  assert.equal((await service.search('600519')).cached, true)
  assert.equal(calls, 1)
  const missing = createSearchService({ getData: () => undefined })
  assert.equal((await missing.search('600519')).ok, false)
})
