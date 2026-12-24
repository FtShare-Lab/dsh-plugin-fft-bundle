import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  apply,
  createPartnerAddRoute,
  createPartnerGroupsRoute,
  WATCHLIST_PARTNER_ADD_ROUTE,
  WATCHLIST_PARTNER_GROUPS_ROUTE,
  WATCHLIST_PARTNER_SERVICE,
} from '../lib/index.js'
import { createPartnerService, toPartnerGroups } from '../lib/partner.js'
import { createWatchlistStore, defaultWatchlist, MAX_ITEMS } from '../lib/store.js'

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-fft-watchlist-partner-'))
  const stateFile = join(dir, 'watchlist-v1.json')
  const preferencesFile = join(dir, 'preferences.json')
  const store = createWatchlistStore({ stateFile, preferencesFile })
  return { dir, stateFile, preferencesFile, store, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

test('listGroups returns all groups and items without internal or quote fields', async () => {
  const { store, cleanup } = await fixture()
  try {
    const seeded = {
      ...defaultWatchlist(),
      groups: [{ id: 'default', name: '默认分组' }, { id: 'tech', name: '科技' }],
      items: [
        { symbol: '600106.XSHG', name: '重庆路桥', groupId: 'default' },
        { symbol: '600519.XSHG', name: '贵州茅台', groupId: 'default' },
        { symbol: '600519.XSHG', name: '贵州茅台', groupId: 'tech' },
      ],
      activeGroupId: 'tech',
      sort: 'change_desc',
    }
    assert.equal((await store.saveState(seeded, 0)).ok, true)
    const service = createPartnerService(store)
    const result = await service.listGroups()
    assert.deepEqual(result, {
      ok: true,
      groups: [
        {
          id: 'default',
          name: '默认分组',
          items: [
            { symbol: '600106.XSHG', name: '重庆路桥' },
            { symbol: '600519.XSHG', name: '贵州茅台' },
          ],
        },
        { id: 'tech', name: '科技', items: [{ symbol: '600519.XSHG', name: '贵州茅台' }] },
      ],
    })
    assert.deepEqual(Object.keys(result).sort(), ['groups', 'ok'])
    assert.deepEqual(Object.keys(result.groups[0]).sort(), ['id', 'items', 'name'])
    assert.deepEqual(Object.keys(result.groups[0].items[0]).sort(), ['name', 'symbol'])
    assert.deepEqual(Object.keys(toPartnerGroups({ groups: [], items: [] })), [])
  } finally { await cleanup() }
})

test('addSymbol is case-normalizing, idempotent, defaults to default, and preserves other groups', async () => {
  const { store, cleanup } = await fixture()
  try {
    const service = createPartnerService(store)
    const first = await service.addSymbol({ symbol: ' 600106.xshg ', name: ' 重庆路桥 ' })
    assert.deepEqual(first, {
      ok: true,
      groupId: 'default',
      symbol: '600106.XSHG',
      item: { symbol: '600106.XSHG', name: '重庆路桥' },
      added: true,
    })
    let state = (await store.readState()).watchlist
    assert.equal(state.revision, 1)
    assert.deepEqual(state.items, [{ symbol: '600106.XSHG', name: '重庆路桥', groupId: 'default' }])
    assert.equal(state.activeGroupId, 'default')
    assert.equal(state.sort, 'manual')

    const duplicate = await service.addSymbol({ symbol: '600106.XSHG', name: '另一名称' })
    assert.equal(duplicate.ok, true)
    assert.equal(duplicate.added, false)
    assert.deepEqual(duplicate.item, { symbol: '600106.XSHG', name: '重庆路桥' })
    assert.equal((await store.readState()).watchlist.revision, 1)

    const withGroup = await store.saveState({ ...state, groups: [...state.groups, { id: 'tech', name: '科技' }] }, state.revision)
    assert.equal(withGroup.ok, true)
    const otherGroup = await service.addSymbol({ symbol: '600106.XSHG', groupId: 'tech' })
    assert.deepEqual(otherGroup, {
      ok: true,
      groupId: 'tech',
      symbol: '600106.XSHG',
      item: { symbol: '600106.XSHG', name: '600106.XSHG' },
      added: true,
    })
    state = (await store.readState()).watchlist
    assert.deepEqual(state.items, [
      { symbol: '600106.XSHG', name: '重庆路桥', groupId: 'default' },
      { symbol: '600106.XSHG', name: '600106.XSHG', groupId: 'tech' },
    ])
    assert.equal(state.revision, 3)

    const again = await service.addSymbol({ symbol: '600106.XSHG', groupId: 'tech' })
    assert.equal(again.ok, true)
    assert.equal(again.added, false)
  } finally { await cleanup() }
})

test('addSymbol reports invalid input, missing groups and the membership limit', async () => {
  const { store, cleanup } = await fixture()
  try {
    const service = createPartnerService(store)
    const invalidInputs = [
      null,
      [],
      {},
      { symbol: '   ' },
      { symbol: 'X'.repeat(65) },
      { symbol: '600519.XSHG', name: 42 },
      { symbol: '600519.XSHG', name: '名'.repeat(81) },
      { symbol: '600519.XSHG', groupId: 42 },
      { symbol: '600519.XSHG', groupId: 'g'.repeat(49) },
    ]
    for (const input of invalidInputs) {
      const result = await service.addSymbol(input)
      assert.equal(result.ok, false)
      assert.equal(result.error, 'watchlist_invalid_request')
    }
    const missing = await service.addSymbol({ symbol: '600519.XSHG', groupId: 'missing' })
    assert.equal(missing.ok, false)
    assert.equal(missing.error, 'watchlist_group_not_found')
    assert.equal((await store.readState()).watchlist.revision, 0)

    const full = {
      ...defaultWatchlist(),
      items: Array.from({ length: MAX_ITEMS }, (_, index) => ({
        symbol: `S${String(index).padStart(4, '0')}`,
        name: `S${index}`,
        groupId: 'default',
      })),
    }
    assert.equal((await store.saveState(full, 0)).ok, true)
    const existing = await service.addSymbol({ symbol: 'S0000' })
    assert.equal(existing.ok, true)
    assert.equal(existing.added, false)
    const overflow = await service.addSymbol({ symbol: 'NEW' })
    assert.equal(overflow.ok, false)
    assert.equal(overflow.error, 'watchlist_limit_reached')
    assert.equal((await store.readState()).watchlist.items.length, MAX_ITEMS)
  } finally { await cleanup() }
})

test('concurrent addSymbol calls are serialized without losing memberships', async () => {
  const { store, cleanup } = await fixture()
  try {
    const service = createPartnerService(store)
    const symbols = Array.from({ length: 8 }, (_, index) => `60${String(index).padStart(4, '0')}`)
    const results = await Promise.all(symbols.map(symbol => service.addSymbol({ symbol, name: `股票${symbol}` })))
    assert.equal(results.every(result => result.ok === true && result.added === true), true)
    const state = (await store.readState()).watchlist
    assert.equal(state.revision, symbols.length)
    assert.deepEqual(state.items.map(item => item.symbol), symbols)
  } finally { await cleanup() }
})

test('addSymbol retries up to three revision conflicts and reports a final conflict', async () => {
  const { store, cleanup } = await fixture()
  try {
    let conflictsLeft = 3
    let saves = 0
    const wrapped = {
      readState: () => store.readState(),
      saveState: async (next, revision) => {
        saves += 1
        if (conflictsLeft > 0) {
          conflictsLeft -= 1
          return { ok: false, error: 'watchlist_conflict', message: 'conflict' }
        }
        return store.saveState(next, revision)
      },
    }
    const service = createPartnerService(wrapped)
    const added = await service.addSymbol({ symbol: '600106.XSHG' })
    assert.equal(added.ok, true)
    assert.equal(added.added, true)
    assert.equal(saves, 4)

    conflictsLeft = 99
    saves = 0
    const retried = await service.addSymbol({ symbol: '600519.XSHG' })
    assert.equal(retried.ok, false)
    assert.equal(retried.error, 'watchlist_conflict')
    assert.equal(saves, 4)
  } finally { await cleanup() }
})

function request(method, path, body) {
  return new Request(`http://localhost${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
}

test('partner HTTP routes expose only group listing and symbol addition', async () => {
  const { store, cleanup } = await fixture()
  try {
    const service = createPartnerService(store)
    const groupsRoute = createPartnerGroupsRoute(service)
    const addRoute = createPartnerAddRoute(service)
    assert.equal(groupsRoute.path, WATCHLIST_PARTNER_GROUPS_ROUTE)
    assert.equal(addRoute.path, WATCHLIST_PARTNER_ADD_ROUTE)

    let response = await groupsRoute.fetch(request('GET', groupsRoute.path))
    assert.equal(response.status, 200)
    assert.deepEqual((await response.json()).groups, [{ id: 'default', name: '默认分组', items: [] }])
    response = await groupsRoute.fetch(request('POST', groupsRoute.path, {}))
    assert.equal(response.status, 405)

    response = await addRoute.fetch(request('POST', addRoute.path, { symbol: '600519.xshg', name: '贵州茅台' }))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      ok: true,
      groupId: 'default',
      symbol: '600519.XSHG',
      item: { symbol: '600519.XSHG', name: '贵州茅台' },
      added: true,
    })
    response = await addRoute.fetch(request('POST', addRoute.path, { symbol: '600519.XSHG', groupId: 'missing' }))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).error, 'watchlist_group_not_found')
    response = await addRoute.fetch(new Request(`http://localhost${addRoute.path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error, 'invalid_body')
    response = await addRoute.fetch(request('POST', addRoute.path, []))
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error, 'invalid_body')
    response = await addRoute.fetch(request('GET', addRoute.path))
    assert.equal(response.status, 405)
  } finally { await cleanup() }
})

test('apply provides the narrow partner service beside the privileged service and registers routes', async () => {
  const { stateFile, preferencesFile, cleanup } = await fixture()
  try {
    const services = {}
    const routes = []
    const connection = { fetch: { register: route => { routes.push(route); return () => {} } } }
    const ctx = {
      provide: (name, value) => { services[name] = value },
      get: () => undefined,
      inject: (deps, callback) => {
        if (deps.includes('connection')) callback({ get: name => name === 'connection' ? connection : undefined, effect: task => task() })
      },
    }
    apply(ctx, { stateFile, preferencesFile })
    assert.deepEqual(Object.keys(services[WATCHLIST_PARTNER_SERVICE]).sort(), ['addSymbol', 'listGroups'])
    assert.equal(typeof services['ft.watchlist.v1'].save, 'function')
    assert.equal(services[WATCHLIST_PARTNER_SERVICE].save, undefined)
    assert.deepEqual(routes.map(route => route.path).sort(), [
      '/api/ft-watchlist/partner/add',
      '/api/ft-watchlist/partner/groups',
      '/api/ft-watchlist/preferences',
      '/api/ft-watchlist/quotes',
      '/api/ft-watchlist/search',
      '/api/ft-watchlist/sparklines',
      '/api/ft-watchlist/state',
    ])
  } finally { await cleanup() }
})
