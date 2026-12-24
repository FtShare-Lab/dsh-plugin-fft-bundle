/**
 * Narrow partner API for other plugins: list every watchlist group and add a
 * single symbol. Deliberately excludes the full document snapshot/save and
 * preferences surfaces owned by the internal `ft.watchlist.v1` service.
 */
import { MAX_ITEMS } from './store.js'

export const WATCHLIST_PARTNER_SERVICE = 'ft.watchlist.partner.v1'
export const WATCHLIST_PARTNER_GROUPS_ROUTE = '/api/ft-watchlist/partner/groups'
export const WATCHLIST_PARTNER_ADD_ROUTE = '/api/ft-watchlist/partner/add'

const MAX_ATTEMPTS = 3
const characters = value => Array.from(value).length
const updateQueues = new WeakMap()

function failure(error, message) {
  return { ok: false, error, message }
}

function invalid(message) {
  return failure('watchlist_invalid_request', message)
}

function serializeUpdate(store, task) {
  const previous = updateQueues.get(store) ?? Promise.resolve()
  const next = previous.then(task, task)
  updateQueues.set(store, next.catch(() => {}))
  return next
}

/** Public read model: ordered groups with their ordered { symbol, name } items. */
export function toPartnerGroups(watchlist) {
  const groups = Array.isArray(watchlist?.groups) ? watchlist.groups : []
  const items = Array.isArray(watchlist?.items) ? watchlist.items : []
  return groups.map(group => ({
    id: group.id,
    name: group.name,
    items: items
      .filter(item => item.groupId === group.id)
      .map(item => ({ symbol: item.symbol, name: item.name })),
  }))
}

export async function listPartnerGroups(store) {
  const current = await store.readState()
  if (!current.ok) return failure(current.error, current.message)
  return { ok: true, groups: toPartnerGroups(current.watchlist) }
}

/**
 * Idempotently add one symbol to a group, defaulting to `default`.
 * Retries optimistic-concurrency conflicts against the latest stored revision.
 */
export async function addPartnerSymbol(store, input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return invalid('请求参数无效。')
  const symbol = typeof input.symbol === 'string' ? input.symbol.trim().toUpperCase() : ''
  if (symbol === '') return invalid('需要 symbol。')
  if (characters(symbol) > 64) return invalid('标的代码过长。')
  if (input.name !== undefined && input.name !== null && typeof input.name !== 'string') return invalid('标的名称无效。')
  const trimmedName = typeof input.name === 'string' ? input.name.trim() : ''
  if (characters(trimmedName) > 80) return invalid('标的名称过长。')
  if (input.groupId !== undefined && input.groupId !== null && typeof input.groupId !== 'string') return invalid('分组 id 无效。')
  const groupId = typeof input.groupId === 'string' && input.groupId.trim() !== '' ? input.groupId.trim() : 'default'
  if (characters(groupId) > 48) return invalid('分组 id 过长。')
  const name = trimmedName === '' ? symbol : trimmedName

  return serializeUpdate(store, async () => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const current = await store.readState()
      if (!current.ok) return failure(current.error, current.message)
      const watchlist = current.watchlist
      if (!watchlist.groups.some(group => group.id === groupId)) {
        return failure('watchlist_group_not_found', '分组不存在。')
      }
      const existing = watchlist.items.find(item => item.groupId === groupId && item.symbol === symbol)
      if (existing !== undefined) {
        return { ok: true, groupId, symbol, item: { symbol: existing.symbol, name: existing.name }, added: false }
      }
      if (watchlist.items.length >= MAX_ITEMS) {
        return failure('watchlist_limit_reached', '自选已达到 200 条归属上限。')
      }
      const next = {
        ...watchlist,
        items: [...watchlist.items, { symbol, name, groupId }],
      }
      const saved = await store.saveState(next, watchlist.revision)
      if (saved.ok) {
        return { ok: true, groupId, symbol, item: { symbol, name }, added: true }
      }
      if (saved.error !== 'watchlist_conflict') return failure(saved.error, saved.message)
    }
    return failure('watchlist_conflict', '自选已在另一处更新，请重试。')
  })
}

/** Host service offered to partner plugins. */
export function createPartnerService(store) {
  return Object.freeze({
    listGroups: () => listPartnerGroups(store),
    addSymbol: input => addPartnerSymbol(store, input),
  })
}
