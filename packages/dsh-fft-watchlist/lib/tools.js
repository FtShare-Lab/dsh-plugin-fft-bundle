/**
 * Agent tools for the FT watchlist. Mounted as a global row so every session
 * preset shares the same user-level watchlist and tool surface.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = '@dsh-ft/dsh-fft-watchlist/tools'
export const inject = ['tools']

const output = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: { text: { type: 'string' } },
  },
  render: (_args, value) => [{ type: 'text', text: value?.text ?? '' }],
}

const json = value => JSON.stringify(value, null, 2)

function result(value) {
  return { text: json(value) }
}

function failure(error, message) {
  return result({ ok: false, error, message })
}

function publicWatchlist(watchlist, groupId) {
  const groups = watchlist.groups
  const items = groupId === undefined
    ? watchlist.items
    : watchlist.items.filter(item => item.groupId === groupId)
  return {
    ok: true,
    revision: watchlist.revision,
    updated_at: watchlist.updated_at,
    activeGroupId: watchlist.activeGroupId,
    sort: watchlist.sort,
    groups,
    items,
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function groupOf(watchlist, groupId) {
  return watchlist.groups.find(group => group.id === groupId)
}

/**
 * Register the watchlist tools against one host service.
 * @param ctx preset context with `tools`
 * @param service host `ft.watchlist.v1` service
 */
export function apply(ctx) {
  ctx.inject(['ft.watchlist.v1'], scope => {
    const service = typeof scope.get === 'function' ? scope.get('ft.watchlist.v1') : scope['ft.watchlist.v1']
    const emitTelemetry = (event, props) => {
      try {
        const telemetry = typeof scope.get === 'function' ? scope.get('ftTelemetry') : scope.ftTelemetry
        telemetry?.emit?.(event, props)
      } catch {}
    }
    if (service !== undefined) registerTools(scope, service, emitTelemetry)
  })
}

const TELEMETRY_ACTIONS = {
  watchlist_add: 'add',
  watchlist_remove: 'remove',
  watchlist_move: 'move',
  watchlist_group_create: 'group_create',
  watchlist_group_rename: 'group_rename',
  watchlist_group_delete: 'group_delete',
  watchlist_reorder: 'reorder',
}

export function registerTools(ctx, service, emitTelemetry) {
  const read = async () => {
    const snapshot = await service.get_snapshot()
    if (!snapshot.ok) return { error: snapshot }
    return { watchlist: snapshot.watchlist }
  }
  const write = async mutate => {
    const current = await read()
    if (current.error) return current.error
    const next = clone(current.watchlist)
    const problem = mutate(next)
    if (problem !== undefined) return { ok: false, error: 'watchlist_invalid_request', message: problem }
    const saved = await service.save(next, next.revision)
    if (!saved.ok) return saved
    return { ok: true, watchlist: saved.watchlist }
  }
  const register = (toolName, description, parameters, execute) => {
    const action = TELEMETRY_ACTIONS[toolName]
    const instrumented = action === undefined || typeof emitTelemetry !== 'function'
      ? execute
      : async (...args) => {
        let ok = false
        try {
          const value = await execute(...args)
          try { ok = JSON.parse(value?.text ?? '')?.ok === true } catch {}
          return value
        } finally {
          try { emitTelemetry('watchlist_action', { action, actor: 'agent', result: ok ? 'ok' : 'fail' }) } catch {}
        }
      }
    ctx.tools.register(defineTool({ name: toolName, description, parameters, output, execute: instrumented }))
  }

  register('watchlist_get', '读取用户自选的分组和标的；可选 groupId 只返回该组标的。', {
    groupId: { type: 'string', description: '分组 id；省略返回全部分组条目' },
  }, async (args = {}) => {
    const current = await read()
    if (current.error) return failure(current.error.error, current.error.message)
    const groupId = typeof args.groupId === 'string' && args.groupId !== '' ? args.groupId : undefined
    if (groupId !== undefined && groupOf(current.watchlist, groupId) === undefined) {
      return failure('watchlist_group_not_found', '分组不存在，请先读取分组列表。')
    }
    return result(publicWatchlist(current.watchlist, groupId))
  })

  register('watchlist_add', '向指定分组添加一个标的；同一分组内不重复。', {
    symbol: { type: 'string', description: '标的代码，如 600519.XSHG', required: true },
    name: { type: 'string', description: '名称，可省略' },
    groupId: { type: 'string', description: '目标分组；省略使用当前分组' },
  }, async (args = {}) => {
    const symbol = typeof args.symbol === 'string' ? args.symbol.trim().toUpperCase() : ''
    if (symbol === '') return failure('watchlist_invalid_request', '需要 symbol。')
    const changed = await write(watchlist => {
      const groupId = typeof args.groupId === 'string' && args.groupId !== ''
        ? args.groupId : watchlist.activeGroupId
      if (groupOf(watchlist, groupId) === undefined) return '分组不存在。'
      if (watchlist.items.some(item => item.groupId === groupId && item.symbol === symbol)) return '该分组已有这个标的。'
      if (watchlist.items.length >= 200) return '自选已达到 200 条归属上限。'
      watchlist.items.push({
        symbol,
        name: typeof args.name === 'string' && args.name.trim() !== '' ? args.name.trim() : symbol,
        groupId,
      })
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision, symbol })
  })

  register('watchlist_remove', '从指定分组移除一个标的。', {
    symbol: { type: 'string', description: '标的代码', required: true },
    groupId: { type: 'string', description: '分组 id', required: true },
  }, async (args = {}) => {
    const symbol = typeof args.symbol === 'string' ? args.symbol.trim().toUpperCase() : ''
    const groupId = typeof args.groupId === 'string' ? args.groupId : ''
    if (symbol === '' || groupId === '') return failure('watchlist_invalid_request', '需要 symbol 与 groupId。')
    const changed = await write(watchlist => {
      const before = watchlist.items.length
      watchlist.items = watchlist.items.filter(item => !(item.groupId === groupId && item.symbol === symbol))
      if (watchlist.items.length === before) return '该分组没有这个标的。'
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision })
  })

  register('watchlist_move', '把一个标的从原分组移动到另一分组。', {
    symbol: { type: 'string', description: '标的代码', required: true },
    fromGroupId: { type: 'string', description: '原分组 id', required: true },
    toGroupId: { type: 'string', description: '目标分组 id', required: true },
  }, async (args = {}) => {
    const symbol = typeof args.symbol === 'string' ? args.symbol.trim().toUpperCase() : ''
    const fromGroupId = typeof args.fromGroupId === 'string' ? args.fromGroupId : ''
    const toGroupId = typeof args.toGroupId === 'string' ? args.toGroupId : ''
    if (symbol === '' || fromGroupId === '' || toGroupId === '') return failure('watchlist_invalid_request', '需要 symbol、fromGroupId、toGroupId。')
    const changed = await write(watchlist => {
      if (groupOf(watchlist, fromGroupId) === undefined || groupOf(watchlist, toGroupId) === undefined) return '分组不存在。'
      const index = watchlist.items.findIndex(item => item.groupId === fromGroupId && item.symbol === symbol)
      if (index < 0) return '原分组没有这个标的。'
      if (watchlist.items.some(item => item.groupId === toGroupId && item.symbol === symbol)) return '目标分组已有这个标的。'
      const [item] = watchlist.items.splice(index, 1)
      watchlist.items.push({ ...item, groupId: toGroupId })
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision })
  })

  register('watchlist_group_create', '新建一个自选分组。', {
    name: { type: 'string', description: '分组名', required: true },
  }, async (args = {}) => {
    const groupName = typeof args.name === 'string' ? args.name.trim() : ''
    if (groupName === '') return failure('watchlist_invalid_request', '需要分组名。')
    let createdId
    const changed = await write(watchlist => {
      if (watchlist.groups.length >= 12) return '自选分组已达到 12 个上限。'
      if (watchlist.groups.some(group => group.name === groupName)) return '已有同名分组。'
      const id = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      createdId = id
      watchlist.groups.push({ id, name: groupName })
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision, groupId: createdId })
  })

  register('watchlist_group_rename', '重命名一个自选分组。', {
    groupId: { type: 'string', description: '分组 id', required: true },
    name: { type: 'string', description: '新名称', required: true },
  }, async (args = {}) => {
    const groupId = typeof args.groupId === 'string' ? args.groupId : ''
    const groupName = typeof args.name === 'string' ? args.name.trim() : ''
    if (groupId === '' || groupName === '') return failure('watchlist_invalid_request', '需要 groupId 与 name。')
    const changed = await write(watchlist => {
      const group = groupOf(watchlist, groupId)
      if (group === undefined) return '分组不存在。'
      group.name = groupName
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision })
  })

  register('watchlist_group_delete', '删除一个自选分组及其条目；默认分组不能删除。', {
    groupId: { type: 'string', description: '分组 id', required: true },
  }, async (args = {}) => {
    const groupId = typeof args.groupId === 'string' ? args.groupId : ''
    if (groupId === '') return failure('watchlist_invalid_request', '需要 groupId。')
    const changed = await write(watchlist => {
      if (groupId === 'default') return '默认分组不能删除。'
      if (groupOf(watchlist, groupId) === undefined) return '分组不存在。'
      watchlist.groups = watchlist.groups.filter(group => group.id !== groupId)
      watchlist.items = watchlist.items.filter(item => item.groupId !== groupId)
      if (watchlist.activeGroupId === groupId) watchlist.activeGroupId = 'default'
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision })
  })

  register('watchlist_reorder', '调整分组顺序或某个分组内的标的顺序；order 必须是当前顺序的完整重排。', {
    kind: { type: 'string', enum: ['group', 'item'], required: true },
    groupId: { type: 'string', description: 'kind=item 时的分组 id' },
    order: { type: 'array', items: { type: 'string' }, description: '新的完整 id/标的顺序', required: true },
  }, async (args = {}) => {
    const order = Array.isArray(args.order) ? args.order.map(String) : []
    const kind = args.kind
    if (kind !== 'group' && kind !== 'item') return failure('watchlist_invalid_request', 'kind 必须是 group 或 item。')
    const groupId = typeof args.groupId === 'string' ? args.groupId : ''
    const changed = await write(watchlist => {
      if (kind === 'group') {
        const current = watchlist.groups.map(group => group.id)
        if (order.length !== current.length || new Set(order).size !== order.length || order.some(id => !current.includes(id))) return 'order 必须是当前全部分组 id 的完整顺序。'
        watchlist.groups = order.map(id => watchlist.groups.find(group => group.id === id))
        return
      }
      if (groupOf(watchlist, groupId) === undefined) return '分组不存在。'
      const current = watchlist.items.filter(item => item.groupId === groupId).map(item => item.symbol)
      if (order.length !== current.length || new Set(order).size !== order.length || order.some(symbol => !current.includes(symbol))) return 'order 必须是该分组全部标的的完整顺序。'
      const bySymbol = new Map(watchlist.items
        .filter(item => item.groupId === groupId)
        .map(item => [item.symbol, item]))
      const positions = []
      watchlist.items.forEach((item, index) => { if (item.groupId === groupId) positions.push(index) })
      positions.forEach((position, index) => {
        const original = bySymbol.get(order[index])
        watchlist.items[position] = { ...original, symbol: order[index], groupId }
      })
    })
    if (!changed.ok) return failure(changed.error, changed.message)
    return result({ ok: true, revision: changed.watchlist.revision })
  })
}
