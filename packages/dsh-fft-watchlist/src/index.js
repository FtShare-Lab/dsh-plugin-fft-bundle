/**
 * Host half of the FT watchlist: local persistence, HTTP routes for the
 * browser half, and the versioned `ft.watchlist.v1` host service.
 */
import { createQuoteService } from './quotes.js'
import { createSearchService } from './search.js'
import { createSparklineService } from './sparklines.js'
import { createWatchlistStore } from './store.js'
import {
  createPartnerService,
  WATCHLIST_PARTNER_ADD_ROUTE,
  WATCHLIST_PARTNER_GROUPS_ROUTE,
  WATCHLIST_PARTNER_SERVICE,
} from './partner.js'

export const name = '@dsh-ft/dsh-fft-watchlist'
export const WATCHLIST_SERVICE = 'ft.watchlist.v1'

export const WATCHLIST_STATE_ROUTE = '/api/ft-watchlist/state'
export const WATCHLIST_PREFERENCES_ROUTE = '/api/ft-watchlist/preferences'
export const WATCHLIST_QUOTES_ROUTE = '/api/ft-watchlist/quotes'
export const WATCHLIST_SPARKLINES_ROUTE = '/api/ft-watchlist/sparklines'
export const WATCHLIST_SEARCH_ROUTE = '/api/ft-watchlist/search'
export { WATCHLIST_PARTNER_ADD_ROUTE, WATCHLIST_PARTNER_GROUPS_ROUTE, WATCHLIST_PARTNER_SERVICE }

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

/** Route serving the watchlist document for the browser half. */
export function createStateRoute(store) {
  return {
    path: WATCHLIST_STATE_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'GET') {
        const result = await store.readState()
        return json(200, result)
      }
      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 GET / POST' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体不是 JSON' })
      }
      if (body === null || typeof body !== 'object' || body.watchlist === undefined) {
        return json(400, { ok: false, error: 'invalid_body', message: '缺少 watchlist' })
      }
      const result = await store.saveState(body.watchlist, body.revision)
      return json(200, result)
    },
  }
}

/** Route serving the watchlist UI preferences (bottom bar, refresh). */
export function createPreferencesRoute(store) {
  return {
    path: WATCHLIST_PREFERENCES_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'GET') {
        return json(200, await store.readPreferences())
      }
      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 GET / POST' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体不是 JSON' })
      }
      if (body === null || typeof body !== 'object' || body.preferences === undefined) {
        return json(400, { ok: false, error: 'invalid_body', message: '缺少 preferences' })
      }
      return json(200, await store.savePreferences(body.preferences))
    },
  }
}

/** Route that returns the currently visible A-share quotes in one batch. */
export function createQuotesRoute(quotes) {
  return {
    path: WATCHLIST_QUOTES_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 POST' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体不是 JSON' })
      }
      if (body === null || typeof body !== 'object' || !Array.isArray(body.symbols)) {
        return json(400, { ok: false, error: 'invalid_body', message: '缺少 symbols' })
      }
      if (body.symbols.length > 50) {
        return json(400, { ok: false, error: 'too_many_symbols', message: '一次最多查询 50 个标的' })
      }
      return json(200, await quotes.fetchQuotes(body.symbols, { force: body.force === true }))
    },
  }
}

/** Route for lazy, bounded mini-sparkline data (v4 intraday or v1 daily fallback). */
export function createSparklinesRoute(sparklines) {
  return {
    path: WATCHLIST_SPARKLINES_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 POST' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体不是 JSON' })
      }
      if (body === null || typeof body !== 'object' || !Array.isArray(body.symbols)) {
        return json(400, { ok: false, error: 'invalid_body', message: '缺少 symbols' })
      }
      if (body.symbols.length > 20) {
        return json(400, { ok: false, error: 'too_many_symbols', message: '一次最多查询 20 个标的' })
      }
      return json(200, await sparklines.fetchSparklines(body.symbols))
    },
  }
}

/** Route that searches symbols by code or name through FTShare. */
export function createSearchRoute(search) {
  return {
    path: WATCHLIST_SEARCH_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 POST' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体不是 JSON' })
      }
      if (body === null || typeof body !== 'object' || typeof body.query !== 'string') {
        return json(400, { ok: false, error: 'invalid_body', message: '缺少 query' })
      }
      if (body.query.length > 100) {
        return json(400, { ok: false, error: 'query_too_long', message: '搜索词过长' })
      }
      return json(200, await search.search(body.query, { force: body.force === true }))
    },
  }
}

/** Read-only partner route: all groups and their { symbol, name } items. */
export function createPartnerGroupsRoute(partner) {
  return {
    path: WATCHLIST_PARTNER_GROUPS_ROUTE,
    methods: ['GET'],
    async fetch(request) {
      if (request.method !== 'GET') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 GET' })
      }
      return json(200, await partner.listGroups())
    },
  }
}

/** Add-only partner route; domain errors stay in the structured 200 envelope. */
export function createPartnerAddRoute(partner) {
  return {
    path: WATCHLIST_PARTNER_ADD_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed', message: '只支持 POST' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体不是 JSON' })
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return json(400, { ok: false, error: 'invalid_body', message: '请求体无效' })
      }
      return json(200, await partner.addSymbol(body))
    },
  }
}

/** Create the host service offered to other plugins. */
export function createWatchlistService(store) {
  return Object.freeze({
    async get_snapshot() {
      const result = await store.readState()
      if (!result.ok) return result
      return { ok: true, schema_version: 1, watchlist: result.watchlist }
    },
    async save(watchlist, expectedRevision) {
      const result = await store.saveState(watchlist, expectedRevision)
      if (!result.ok) return result
      return { ok: true, schema_version: 1, watchlist: result.watchlist }
    },
    async get_preferences() {
      const result = await store.readPreferences()
      if (!result.ok) return result
      return { ok: true, schema_version: 1, preferences: result.preferences }
    },
    async save_preferences(preferences) {
      const result = await store.savePreferences(preferences)
      if (!result.ok) return result
      return { ok: true, schema_version: 1, preferences: result.preferences }
    },
  })
}

/**
 * @param {object} ctx host plugin context
 * @param {{stateFile?: string, preferencesFile?: string}} [config]
 */
export function apply(ctx, config = {}) {
  const store = createWatchlistStore({
    stateFile: config.stateFile,
    preferencesFile: config.preferencesFile,
    seedOnMissing: config.seedOnMissing !== false,
  })
  const partner = createPartnerService(store)
  if (typeof ctx.provide === 'function') {
    ctx.provide(WATCHLIST_SERVICE, createWatchlistService(store))
    ctx.provide(WATCHLIST_PARTNER_SERVICE, partner)
  }
  // Bundle-internal package: ftshare/settings are installed and mounted by
  // the root bundle. Do not add them as peer/dependencies until this package
  // is released independently; keep the lookup optional for graceful fallback.
  const getData = () => {
    try {
      return typeof ctx.get === 'function' ? ctx.get('ftshareData') : ctx.ftshareData
    } catch {
      return undefined
    }
  }
  const quotes = createQuoteService({ getData })
  const search = createSearchService({ getData })
  const resolveKey = async () => {
    try {
      const settings = typeof ctx.get === 'function' ? ctx.get('ftshareSettings') : ctx.ftshareSettings
      const key = await settings?.apiKey?.resolve?.()
      return typeof key === 'string' && key.trim() !== '' ? key : undefined
    } catch {
      return undefined
    }
  }
  const sparklines = createSparklineService({ getData, resolveKey })
  ctx.inject?.(['connection'], scope => {
    const connection = scope.get?.('connection') ?? scope.connection
    if (connection === undefined || typeof connection.fetch?.register !== 'function') return
    scope.effect?.(() => connection.fetch.register(createStateRoute(store)), 'dsh-fft-watchlist: state route')
    scope.effect?.(() => connection.fetch.register(createPreferencesRoute(store)), 'dsh-fft-watchlist: preferences route')
    scope.effect?.(() => connection.fetch.register(createQuotesRoute(quotes)), 'dsh-fft-watchlist: quotes route')
    scope.effect?.(() => connection.fetch.register(createSparklinesRoute(sparklines)), 'dsh-fft-watchlist: sparklines route')
    scope.effect?.(() => connection.fetch.register(createSearchRoute(search)), 'dsh-fft-watchlist: search route')
    scope.effect?.(() => connection.fetch.register(createPartnerGroupsRoute(partner)), 'dsh-fft-watchlist: partner groups route')
    scope.effect?.(() => connection.fetch.register(createPartnerAddRoute(partner)), 'dsh-fft-watchlist: partner add route')
  })
}
