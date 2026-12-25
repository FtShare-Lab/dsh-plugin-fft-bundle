import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  createWatchlistStore,
  defaultPreferences,
  defaultWatchlist,
  normalizePreferences,
  normalizeWatchlist,
} from '../lib/store.js'

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-fft-watchlist-'))
  return {
    dir,
    store: createWatchlistStore({
      stateFile: join(dir, 'watchlist-v1.json'),
      preferencesFile: join(dir, 'preferences.json'),
      now: () => 123456789,
    }),
    cleanup: () => rm(dir, { recursive: true, force: true }),
  }
}

test('missing state is an empty compatible document', async () => {
  const { store, cleanup } = await fixture()
  try {
    const result = await store.readState()
    assert.equal(result.ok, true)
    assert.deepEqual(result.watchlist, defaultWatchlist())
  } finally { await cleanup() }
})

test('save increments revision and keeps K-line file shape', async () => {
  const { store, dir, cleanup } = await fixture()
  try {
    const saved = await store.saveState({
      ...defaultWatchlist(),
      groups: [{ id: 'default', name: '默认分组' }, { id: 'g1', name: '核心' }],
      items: [{ symbol: '600519.XSHG', name: '贵州茅台', groupId: 'g1' }],
      activeGroupId: 'g1',
    }, 0)
    assert.equal(saved.ok, true)
    assert.equal(saved.watchlist.revision, 1)
    assert.equal(saved.watchlist.updated_at, 123456789)
    const file = JSON.parse(await readFile(join(dir, 'watchlist-v1.json'), 'utf8'))
    assert.equal(file.version, 1)
    assert.equal(file.items[0].groupId, 'g1')
    assert.equal('order' in file.items[0], false)
    assert.equal((await stat(join(dir, 'watchlist-v1.json'))).mode & 0o777, 0o600)
    const reread = await store.readState()
    assert.equal(reread.ok, true)
    assert.deepEqual(reread.watchlist, saved.watchlist)
  } finally { await cleanup() }
})

test('stale revision is rejected without overwriting', async () => {
  const { store, dir, cleanup } = await fixture()
  try {
    await store.saveState(defaultWatchlist(), 0)
    const conflict = await store.saveState({
      ...defaultWatchlist(),
      items: [{ symbol: '000001.XSHE', name: '平安银行', groupId: 'default' }],
    }, 0)
    assert.equal(conflict.ok, false)
    assert.equal(conflict.error, 'watchlist_conflict')
    assert.equal(conflict.watchlist.revision, 1)
    const file = JSON.parse(await readFile(join(dir, 'watchlist-v1.json'), 'utf8'))
    assert.equal(file.items.length, 0)
  } finally { await cleanup() }
})

test('invalid storage is reported and never repaired', async () => {
  const { store, dir, cleanup } = await fixture()
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'watchlist-v1.json'), '{not json')
    const result = await store.readState()
    assert.equal(result.ok, false)
    assert.equal(result.error, 'watchlist_storage_invalid')
    assert.equal(await readFile(join(dir, 'watchlist-v1.json'), 'utf8'), '{not json')
  } finally { await cleanup() }
})

test('normalization keeps duplicate memberships across groups and defaults', () => {
  const result = normalizeWatchlist({
    version: 1,
    groups: [{ id: 'core', name: '核心' }],
    items: [
      { symbol: '600519.xshg', name: '', groupId: 'core' },
      { symbol: '600519.XSHG', name: '贵州茅台', groupId: 'default' },
    ],
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.watchlist.groups.map(group => group.id), ['default', 'core'])
  assert.deepEqual(result.watchlist.items.map(item => [item.symbol, item.groupId, item.name]), [
    ['600519.XSHG', 'core', '600519.XSHG'],
    ['600519.XSHG', 'default', '贵州茅台'],
  ])
})

test('preferences keep per-group bar selections and supported intervals', async () => {
  const { store, cleanup } = await fixture()
  try {
    assert.deepEqual((await store.readPreferences()).preferences, defaultPreferences())
    const prefs = normalizePreferences({
      version: 1,
      bottomBar: { enabled: false, refreshSec: 60, groups: { core: ['600519.XSHG', '600519.XSHG'], bad: 'x' } },
    })
    assert.equal(prefs.bottomBar.enabled, false)
    assert.equal(prefs.bottomBar.refreshSec, 60)
    assert.deepEqual(prefs.bottomBar.groups, { core: ['600519.XSHG'] })
    assert.equal(prefs.viewSort, '')
    assert.equal(normalizePreferences({ ...prefs, viewSort: 'name_desc' }).viewSort, 'name_desc')
    assert.equal(normalizePreferences({ ...prefs, viewSort: 'change_desc' }).viewSort, '')
    assert.equal(prefs.aiResearchTarget, 'new')
    assert.equal(normalizePreferences({ ...prefs, aiResearchTarget: 'current' }).aiResearchTarget, 'current')
    assert.equal(normalizePreferences({ ...prefs, aiResearchTarget: 'auto' }).aiResearchTarget, 'new')
    const saved = await store.savePreferences({ ...prefs, viewSort: 'name_desc', aiResearchTarget: 'current' })
    assert.equal(saved.ok, true)
    assert.deepEqual((await store.readPreferences()).preferences, { ...prefs, viewSort: 'name_desc', aiResearchTarget: 'current' })
  } finally { await cleanup() }
})

test('first-run seed fills only a missing document and keeps an existing empty list empty', async () => {
  const { dir, cleanup } = await fixture()
  try {
    const seeded = createWatchlistStore({ stateFile: join(dir, 'watchlist-v1.json'), preferencesFile: join(dir, 'preferences.json'), seedOnMissing: true })
    const fresh = await seeded.readState()
    assert.deepEqual(fresh.watchlist.items.map(item => item.symbol), ['600519.XSHG', '300750.XSHE', '002594.XSHE', '600036.XSHG', '300308.XSHE', '601899.XSHG'])
    await writeFile(join(dir, 'watchlist-v1.json'), JSON.stringify(defaultWatchlist()))
    const existing = await seeded.readState()
    assert.equal(existing.ok, true)
    assert.equal(existing.watchlist.items.length, 0)
  } finally { await cleanup() }
})
