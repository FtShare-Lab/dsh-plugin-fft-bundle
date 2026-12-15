import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createPreferencesRoute, createStateRoute } from '../lib/index.js'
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
