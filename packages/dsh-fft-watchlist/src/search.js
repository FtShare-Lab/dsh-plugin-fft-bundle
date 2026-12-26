/**
 * Simple symbol search over the host FTShare provider. Results are identity
 * hits only (symbol + name); the watchlist add flow supplies the membership.
 */
const SOURCE = 'ft_v1_search'

function pickString(row, keys) {
  for (const key of keys) {
    const value = row[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return undefined
}

function flatten(rows) {
  const out = []
  const visit = (value, parent) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, parent)
      return
    }
    if (value === null || typeof value !== 'object') return
    const row = parent === undefined ? value : { ...parent, ...value }
    if (Array.isArray(row.items)) {
      for (const item of row.items) visit(item, row)
      return
    }
    out.push(row)
  }
  for (const row of rows) visit(row)
  return out
}

export function normalizeSearchSymbol(value) {
  const raw = String(value ?? '').trim().toUpperCase()
  if (raw === '') return ''
  return raw
    .replace(/\.(SH|XSHG)$/u, '.XSHG')
    .replace(/\.(SZ|XSHE)$/u, '.XSHE')
    .replace(/\.(BJ|BJSE)$/u, '.BJSE')
    .replace(/\.(HKG|XHKG)$/u, '.HK')
    .replace(/\.(NASDAQ|NYSE)$/u, '.US')
}

/**
 * @param {{getData: () => any, ttlMs?: number, clock?: () => number}} options
 */
export function createSearchService({ getData, ttlMs = 30_000, clock = Date.now }) {
  const cache = new Map()
  const inFlight = new Map()

  return Object.freeze({
    async search(query, options = {}) {
      const clean = String(query ?? '').trim()
      if (clean === '') return { ok: true, results: [], fetchedAt: new Date(clock()).toISOString() }
      const key = clean.toLocaleLowerCase()
      const cached = cache.get(key)
      if (options.force !== true && cached !== undefined && clock() - cached.at < ttlMs) {
        return { ...cached.value, cached: true }
      }
      if (inFlight.has(key)) return inFlight.get(key)
      const request = (async () => {
        const data = getData()
        if (data === undefined || typeof data.call !== 'function') {
          return { ok: false, error: 'search_provider_unavailable', message: '行情服务未启用' }
        }
        let result
        try {
          result = await data.call(SOURCE, { query: clean, limit: 10 })
        } catch (error) {
          return { ok: false, error: 'search_failed', message: error instanceof Error ? error.message : String(error) }
        }
        if (result?.notice?.code === 'FTSHARE_KEY_REQUIRED' || result?.reason === 'key_required') {
          return {
            ok: false,
            error: 'key_required',
            reason: 'key_required',
            message: result.notice?.message ?? '需要 FtShare Key，请在设置页配置后继续。',
            fetchedAt: new Date(clock()).toISOString(),
          }
        }
        if (!result?.ok || result.state === 'denied' || result.state === 'failed') {
          return { ok: false, error: 'search_failed', message: result?.notice?.message ?? '搜索接口不可用' }
        }
        const seen = new Set()
        const results = []
        for (const row of flatten(result.rows ?? [])) {
          const symbol = normalizeSearchSymbol(pickString(row, ['symbol', 'symbol_id', 'code', 'symkey']))
          if (symbol === '' || seen.has(symbol)) continue
          const name = pickString(row, ['name', 'symbol_name', 'sec_name']) ?? symbol
          seen.add(symbol)
          results.push({ symbol, name })
          if (results.length >= 10) break
        }
        const value = { ok: true, results, fetchedAt: new Date(clock()).toISOString(), source: SOURCE }
        cache.set(key, { at: clock(), value })
        return value
      })()
      inFlight.set(key, request)
      try {
        return await request
      } finally {
        inFlight.delete(key)
      }
    },
  })
}
