import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createPreferencesRoute, createQuotesRoute, createSparklinesRoute, createStateRoute } from '../lib/index.js'
import { createWatchlistStore, defaultWatchlist } from '../lib/store.js'

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-fft-watchlist-route-'))
  const store = createWatchlistStore({
    stateFile: join(dir, 'watchlist-v1.json'),
    preferencesFile: join(dir, 'preferences.json'),
  })
  return { store, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

function request(method, path, body) {
  return new Request(`http://localhost${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
}

test('state route reads, writes and reports revision conflicts', async () => {
  const { store, cleanup } = await fixture()
  try {
    const route = createStateRoute(store)
    const initial = await (await route.fetch(request('GET', route.path))).json()
    assert.equal(initial.ok, true)
    assert.equal(initial.watchlist.revision, 0)
    const saved = await (await route.fetch(request('POST', route.path, { watchlist: defaultWatchlist(), revision: 0 }))).json()
    assert.equal(saved.ok, true)
    assert.equal(saved.watchlist.revision, 1)
    const conflict = await (await route.fetch(request('POST', route.path, { watchlist: defaultWatchlist(), revision: 0 }))).json()
    assert.equal(conflict.ok, false)
    assert.equal(conflict.error, 'watchlist_conflict')
  } finally { await cleanup() }
})

test('preferences route validates JSON bodies', async () => {
  const { store, cleanup } = await fixture()
  try {
    const route = createPreferencesRoute(store)
    const initial = await (await route.fetch(request('GET', route.path))).json()
    assert.equal(initial.ok, true)
    assert.equal(initial.preferences.bottomBar.enabled, true)
    const bad = await route.fetch(new Request(`http://localhost${route.path}`, { method: 'POST', body: '{' }))
    assert.equal(bad.status, 400)
    const saved = await (await route.fetch(request('POST', route.path, {
      preferences: { version: 1, bottomBar: { enabled: false, refreshSec: 60, groups: {} } },
    }))).json()
    assert.equal(saved.ok, true)
    assert.equal(saved.preferences.bottomBar.enabled, false)
  } finally { await cleanup() }
})

test('quotes route accepts one batch and rejects oversized requests', async () => {
  let seen
  const route = createQuotesRoute({
    async fetchQuotes(symbols, options) {
      seen = { symbols, options }
      return { ok: true, quotes: [{ symbol: '600519.XSHG', price: 1, changePct: 2 }], fetchedAt: '2026-12-15T00:00:00.000Z' }
    },
  })
  const response = await route.fetch(request('POST', route.path, { symbols: ['600519.XSHG'], force: true }))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.ok, true)
  assert.deepEqual(seen, { symbols: ['600519.XSHG'], options: { force: true } })
  const tooMany = await route.fetch(request('POST', route.path, { symbols: Array.from({ length: 51 }, (_, i) => String(i)) }))
  assert.equal(tooMany.status, 400)
})

test('sparklines route delegates bounded batches and rejects oversized requests', async () => {
  let seen
  const route = createSparklinesRoute({
    async fetchSparklines(symbols) {
      seen = symbols
      return { ok: true, sparklines: [], attempted: [], deferred: symbols }
    },
  })
  const response = await route.fetch(request('POST', route.path, { symbols: ['600519.XSHG'] }))
  assert.equal(response.status, 200)
  assert.deepEqual(seen, ['600519.XSHG'])
  const tooMany = await route.fetch(request('POST', route.path, { symbols: Array.from({ length: 21 }, (_, i) => String(i)) }))
  assert.equal(tooMany.status, 400)
})
