/**
 * Persistent watchlist store.
 *
 * The document is byte-for-byte compatible with K-line's `watchlist-v1.json`:
 * version 1, revision/updated_at, groups, items and the UI fields activeGroupId
 * and sort. Order is carried by array position and is not stored as a field.
 */
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const WATCHLIST_VERSION = 1
export const MAX_GROUPS = 12
export const MAX_ITEMS = 200
const MAX_REVISION = 9_007_199_254_740_991

export function dshHome(env = process.env) {
  const configured = env.DSH_HOME?.trim()
  return configured === undefined || configured === '' ? join(homedir(), '.dsh') : configured
}

export function stateDirectory(env = process.env) {
  return join(dshHome(env), '.dsh-fft-watchlist')
}

export function defaultStateFile(env = process.env) {
  return join(stateDirectory(env), 'watchlist-v1.json')
}

export function defaultPreferencesFile(env = process.env) {
  return join(stateDirectory(env), 'preferences.json')
}

export const DEFAULT_WATCHLIST_ITEMS = [
  { symbol: '600519.XSHG', name: '贵州茅台', groupId: 'default' },
  { symbol: '300750.XSHE', name: '宁德时代', groupId: 'default' },
  { symbol: '002594.XSHE', name: '比亚迪', groupId: 'default' },
  { symbol: '600036.XSHG', name: '招商银行', groupId: 'default' },
  { symbol: '300308.XSHE', name: '中际旭创', groupId: 'default' },
  { symbol: '601899.XSHG', name: '紫金矿业', groupId: 'default' },
]

export function defaultWatchlist(seed = false) {
  return {
    version: WATCHLIST_VERSION,
    revision: 0,
    updated_at: 0,
    groups: [{ id: 'default', name: '默认分组' }],
    items: seed ? DEFAULT_WATCHLIST_ITEMS.map(item => ({ ...item })) : [],
    activeGroupId: 'default',
    sort: 'manual',
  }
}

export function defaultPreferences() {
  return {
    version: 1,
    viewSort: '',
    aiResearchTarget: 'new',
    bottomBar: {
      enabled: true,
      refreshSec: 300,
      groups: {},
    },
  }
}

const characters = value => Array.from(value).length
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0
const failure = (error, message) => ({ ok: false, error, message })

const ERRORS = {
  unreadable: 'watchlist_storage_unreadable',
  invalid: 'watchlist_storage_invalid',
  unsupported: 'watchlist_schema_unsupported',
  conflict: 'watchlist_conflict',
  invalidRevision: 'watchlist_invalid_revision',
  persist: 'watchlist_persist_failed',
}

/**
 * Validate and normalize one watchlist document. Shapes and limits follow
 * K-line's strict snapshot reader so a file accepted there is accepted here.
 * @param {unknown} raw
 * @returns {{ok: true, watchlist: object} | {ok: false, error: string, message: string}}
 */
export function normalizeWatchlist(raw) {
  if (!isRecord(raw)) return failure(ERRORS.invalid, '自选存储格式无效')
  const version = raw.version === undefined ? 1 : raw.version
  if (!Number.isSafeInteger(version) || version !== WATCHLIST_VERSION) {
    return failure(ERRORS.unsupported, '自选存储版本不受支持，请更新插件后重试。')
  }
  const revision = raw.revision === undefined ? 0 : raw.revision
  const updatedAt = raw.updated_at === undefined ? 0 : raw.updated_at
  if (!nonNegativeInteger(revision) || revision > MAX_REVISION || !nonNegativeInteger(updatedAt) || updatedAt > MAX_REVISION) {
    return failure(ERRORS.invalid, '自选存储版本信息无效')
  }
  if (!Array.isArray(raw.groups) || !Array.isArray(raw.items)) {
    return failure(ERRORS.invalid, '自选存储缺少分组或条目')
  }
  if (raw.groups.length > MAX_GROUPS || raw.items.length > MAX_ITEMS) {
    return failure(ERRORS.invalid, '自选存储超过容量')
  }
  const groups = []
  const groupIds = new Set()
  for (const group of raw.groups) {
    if (!isRecord(group) || typeof group.id !== 'string' || group.id.trim() === ''
      || characters(group.id) > 48 || typeof group.name !== 'string' || group.name.trim() === ''
      || characters(group.name) > 24) {
      return failure(ERRORS.invalid, '自选分组格式无效')
    }
    if (groupIds.has(group.id)) return failure(ERRORS.invalid, '自选分组重复')
    groupIds.add(group.id)
    groups.push({ id: group.id, name: group.name })
  }
  if (!groupIds.has('default')) {
    if (groups.length >= MAX_GROUPS) return failure(ERRORS.invalid, '自选分组已满')
    groups.unshift({ id: 'default', name: '默认分组' })
    groupIds.add('default')
  }
  const items = []
  const memberships = new Set()
  for (const item of raw.items) {
    if (!isRecord(item) || typeof item.symbol !== 'string' || item.symbol.trim() === ''
      || characters(item.symbol) > 64) {
      return failure(ERRORS.invalid, '自选条目格式无效')
    }
    const groupId = item.groupId === undefined ? item.group_id : item.groupId
    if (typeof groupId !== 'string' || !groupIds.has(groupId)) {
      return failure(ERRORS.invalid, '自选条目引用不存在的分组')
    }
    const name = item.name === undefined ? item.symbol : item.name
    if (typeof name !== 'string' || characters(name) > 80) {
      return failure(ERRORS.invalid, '自选条目名称无效')
    }
    const symbol = item.symbol.trim().toUpperCase()
    const identity = JSON.stringify([symbol, groupId])
    if (memberships.has(identity)) return failure(ERRORS.invalid, '自选条目重复')
    memberships.add(identity)
    items.push({ symbol, name: name.trim() || symbol, groupId })
  }
  const activeGroupId = typeof raw.activeGroupId === 'string' && groupIds.has(raw.activeGroupId)
    ? raw.activeGroupId : 'default'
  const sort = ['manual', 'change_desc', 'change_asc'].includes(raw.sort) ? raw.sort : 'manual'
  return { ok: true, watchlist: { version: WATCHLIST_VERSION, revision, updated_at: updatedAt, groups, items, activeGroupId, sort } }
}

export function normalizePreferences(raw) {
  const base = defaultPreferences()
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.bottomBar)) return base
  const enabled = typeof raw.bottomBar.enabled === 'boolean' ? raw.bottomBar.enabled : base.bottomBar.enabled
  const refreshSec = [0, 60, 300, 900, 3600].includes(raw.bottomBar.refreshSec)
    ? raw.bottomBar.refreshSec : base.bottomBar.refreshSec
  const viewSort = ['', 'name_asc', 'name_desc'].includes(raw.viewSort) ? raw.viewSort : base.viewSort
  const aiResearchTarget = ['new', 'current'].includes(raw.aiResearchTarget) ? raw.aiResearchTarget : base.aiResearchTarget
  const groups = {}
  if (isRecord(raw.bottomBar.groups)) {
    for (const [groupId, symbols] of Object.entries(raw.bottomBar.groups)) {
      if (typeof groupId !== 'string' || !Array.isArray(symbols)) continue
      const seen = new Set()
      const clean = []
      for (const symbol of symbols) {
        if (typeof symbol !== 'string' || symbol.trim() === '' || seen.has(symbol)) continue
        seen.add(symbol)
        clean.push(symbol)
        if (clean.length >= 12) break
      }
      groups[groupId] = clean
    }
  }
  return { version: 1, viewSort, aiResearchTarget, bottomBar: { enabled, refreshSec, groups } }
}

async function readJsonFile(path) {
  try {
    return { ok: true, value: JSON.parse(await readFile(path, 'utf8')) }
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true, value: undefined }
    if (error instanceof SyntaxError) return failure(ERRORS.invalid, '自选存储格式无效')
    return failure(ERRORS.unreadable, '无法读取自选，请检查存储权限。')
  }
}

async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
  let handle
  try {
    handle = await open(temporary, 'w', 0o600)
    await handle.writeFile(JSON.stringify(value), 'utf8')
    await handle.sync()
    await handle.close()
    handle = undefined
    await rename(temporary, path)
  } catch (error) {
    try { await handle?.close() } catch {}
    try { await unlink(temporary) } catch {}
    throw error
  }
}

/**
 * Create a store bound to one directory. All writes are serialized inside the
 * process; callers pass the revision they last read to reject lost updates.
 */
export function createWatchlistStore(options = {}) {
  const stateFile = resolve(options.stateFile ?? defaultStateFile())
  const preferencesFile = resolve(options.preferencesFile ?? defaultPreferencesFile())
  const seedOnMissing = options.seedOnMissing === true
  const now = options.now ?? (() => Date.now())
  const write = options.write ?? writeJsonAtomic
  let queue = Promise.resolve()
  const serialize = task => {
    const run = queue.then(task, task)
    queue = run.catch(() => {})
    return run
  }

  async function readState() {
    const read = await readJsonFile(stateFile)
    if (!read.ok) return read
    if (read.value === undefined) return { ok: true, watchlist: defaultWatchlist(seedOnMissing) }
    return normalizeWatchlist(read.value)
  }

  async function saveState(input, expectedRevision) {
    return serialize(async () => {
      const current = await readState()
      if (!current.ok) return current
      const normalized = normalizeWatchlist(input)
      if (!normalized.ok) return normalized
      const expected = expectedRevision === undefined
        ? (isRecord(input) && input.revision !== undefined ? input.revision : undefined)
        : expectedRevision
      if (expected !== undefined) {
        if (!nonNegativeInteger(expected)) return failure(ERRORS.invalidRevision, '自选版本号无效')
        if (expected !== current.watchlist.revision) {
          return { ok: false, error: ERRORS.conflict, message: '自选已在另一处更新，请同步后重试', watchlist: current.watchlist }
        }
      }
      const next = {
        ...normalized.watchlist,
        revision: current.watchlist.revision + 1,
        updated_at: now(),
      }
      try {
        await write(stateFile, next)
      } catch {
        return failure(ERRORS.persist, '无法保存自选')
      }
      return { ok: true, watchlist: next }
    })
  }

  async function readPreferences() {
    const read = await readJsonFile(preferencesFile)
    if (!read.ok) return { ok: true, preferences: defaultPreferences() }
    return { ok: true, preferences: normalizePreferences(read.value === undefined ? defaultPreferences() : read.value) }
  }

  async function savePreferences(input) {
    return serialize(async () => {
      const preferences = normalizePreferences(input)
      try {
        await write(preferencesFile, preferences)
      } catch {
        return failure(ERRORS.persist, '无法保存自选设置')
      }
      return { ok: true, preferences }
    })
  }

  return { stateFile, preferencesFile, readState, saveState, readPreferences, savePreferences }
}
