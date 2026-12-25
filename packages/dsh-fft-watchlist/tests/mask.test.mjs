import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../lib/mask.js'

function fakeHost() {
  const listeners = new Map()
  const infos = []
  const warnings = []
  return {
    infos,
    warnings,
    ctx: {
      on(event, listener) {
        const list = listeners.get(event) ?? []
        list.push(listener)
        listeners.set(event, list)
        return () => {}
      },
      logger: () => ({
        info: (...args) => infos.push(args),
        warn: (...args) => warnings.push(args),
      }),
    },
    emit(event, payload) {
      for (const listener of listeners.get(event) ?? []) listener(payload)
    },
  }
}

function fakeAgent(visible, { fail = false } = {}) {
  const names = new Set(visible)
  const restrictCalls = []
  const cleanups = []
  const agent = {
    ctx: {
      tools: {
        getAll: scope => {
          assert.equal(scope, agent, '必须按该 agent 的可见面取工具')
          return [...names].map(name => ({ name }))
        },
        restrict: ({ deny }) => {
          if (fail) throw new Error('restrict failed')
          restrictCalls.push([...deny])
          for (const name of deny) names.delete(name)
          return () => {}
        },
      },
      effect(register) {
        const cleanup = register()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
        return () => {}
      },
    },
  }
  return { names, restrictCalls, cleanups, agent }
}

test('masks visible K-line watchlist tools per agent and covers late arrivals', () => {
  const host = fakeHost()
  apply(host.ctx)

  const early = fakeAgent(['mcp__dsh-kline__get_watchlist', 'mcp__dsh-kline__scan_kline', 'watchlist_get'])
  host.emit('agent/created', { agent: early.agent })
  assert.deepEqual(early.restrictCalls, [['mcp__dsh-kline__get_watchlist']])
  assert.equal(early.names.has('mcp__dsh-kline__scan_kline'), true)
  assert.equal(early.names.has('watchlist_get'), true)
  assert.equal(early.cleanups.length, 1)
  assert.equal(host.warnings.length, 0)
  assert.equal(host.infos.length, 1)

  early.names.add('mcp__dsh-kline__save_watchlist')
  host.emit('tools/change', {})
  assert.deepEqual(early.restrictCalls[1], ['mcp__dsh-kline__save_watchlist'])
  host.emit('tools/change', {})
  assert.equal(early.restrictCalls.length, 2)

  const clean = fakeAgent(['watchlist_get', 'mcp__dsh-kline__scan_kline'])
  host.emit('agent/created', { agent: clean.agent })
  host.emit('tools/change', {})
  assert.deepEqual(clean.restrictCalls, [])
  assert.equal(host.warnings.length, 0)
})

test('restrict failures are logged and swallowed', () => {
  const host = fakeHost()
  apply(host.ctx)
  const broken = fakeAgent(['mcp__dsh-kline__get_watchlist'], { fail: true })
  assert.doesNotThrow(() => host.emit('agent/created', { agent: broken.agent }))
  assert.equal(host.warnings.length, 1)
  assert.equal(host.warnings[0][0], 'watchlist.mask_failed')
  assert.equal(host.warnings[0][1].message, 'restrict failed')
})
