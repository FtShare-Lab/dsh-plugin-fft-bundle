import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerTools } from '../lib/tools.js'
import { maskPlan } from '../lib/mask.js'

function harness() {
  let state = {
    version: 1,
    revision: 0,
    updated_at: 0,
    groups: [{ id: 'default', name: '默认分组' }],
    items: [],
    activeGroupId: 'default',
    sort: 'manual',
  }
  const registered = new Map()
  const service = {
    async get_snapshot() {
      return { ok: true, schema_version: 1, watchlist: JSON.parse(JSON.stringify(state)) }
    },
    async save(next, revision) {
      if (revision !== state.revision) return { ok: false, error: 'watchlist_conflict', message: 'conflict' }
      state = { ...JSON.parse(JSON.stringify(next)), revision: state.revision + 1 }
      return { ok: true, schema_version: 1, watchlist: JSON.parse(JSON.stringify(state)) }
    },
  }
  registerTools({
    tools: { register(definition) { registered.set(definition.name, definition) } },
  }, service)
  const call = async (name, args = {}) => {
    const result = await registered.get(name).execute(args, {})
    return JSON.parse(result.text)
  }
  return { call, state: () => state }
}

test('agent tools manage groups and memberships through revisioned writes', async () => {
  const { call, state } = harness()
  assert.equal((await call('watchlist_get')).ok, true)
  const created = await call('watchlist_group_create', { name: '核心' })
  assert.equal(created.ok, true)
  const groupId = created.groupId
  assert.equal((await call('watchlist_add', { symbol: '600519.XSHG', name: '贵州茅台', groupId })).ok, true)
  assert.equal((await call('watchlist_add', { symbol: '600519.XSHG', groupId })).ok, false)
  const moved = await call('watchlist_move', { symbol: '600519.XSHG', fromGroupId: groupId, toGroupId: 'default' })
  assert.equal(moved.ok, true)
  assert.equal(state().items[0].groupId, 'default')
  const renamed = await call('watchlist_group_rename', { groupId, name: '观察' })
  assert.equal(renamed.ok, true)
  assert.equal(state().groups.find(group => group.id === groupId).name, '观察')
  assert.equal((await call('watchlist_group_delete', { groupId: 'default' })).ok, false)
  assert.equal((await call('watchlist_group_delete', { groupId })).ok, true)
})

test('agent reorder requires a complete order and keeps names aligned', async () => {
  const { call, state } = harness()
  await call('watchlist_add', { symbol: '600519.XSHG', name: '贵州茅台' })
  await call('watchlist_add', { symbol: '00700.HK', name: '腾讯控股' })
  assert.equal((await call('watchlist_reorder', { kind: 'item', groupId: 'default', order: ['00700.HK'] })).ok, false)
  const reordered = await call('watchlist_reorder', { kind: 'item', groupId: 'default', order: ['00700.HK', '600519.XSHG'] })
  assert.equal(reordered.ok, true)
  assert.deepEqual(state().items.map(item => [item.symbol, item.name]), [
    ['00700.HK', '腾讯控股'],
    ['600519.XSHG', '贵州茅台'],
  ])
})

test('mask targets only the two K-line watchlist tools', () => {
  const visible = ['mcp__dsh-kline__get_watchlist', 'mcp__dsh-kline__save_watchlist', 'mcp__dsh-kline__scan_kline', 'watchlist_get']
  assert.deepEqual(maskPlan(visible), ['mcp__dsh-kline__get_watchlist', 'mcp__dsh-kline__save_watchlist'])
})
