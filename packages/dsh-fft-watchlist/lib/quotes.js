/**
 * Quote adapter for the watchlist. The free FTShare tier exposes the A-share
 * snapshot list as one filtered batch call; that keeps a refresh to one
 * request regardless of how many A-share symbols are visible. Other markets
 * remain explicitly unavailable until a matching batch interface is used.
 */
const A_SHARE = /^(?:SH|SZ|BJ)?(\d{6})(?:\.(?:SH|SZ|BJ|XSHG|XSHE|BJSE))?$/iu
const QUOTE_SOURCE = 'ft_v1_daec_stocks'

export function aShareCode(symbol) {
  const match = A_SHARE.exec(String(symbol).trim())
  return match === null ? undefined : match[1]
}

function pickNumber(row, keys) {
  for (const key of keys) {
    const raw = row[key]
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw
    if (typeof raw === 'string' && raw.trim() !== '') {
      const numeric = Number(raw.replace(/,/gu, ''))
      if (Number.isFinite(numeric)) return numeric
    }
  }
  return undefined
}

function pickString(row, keys) {
  for (const key of keys) {
    const raw = row[key]
    if (typeof raw === 'string' && raw.trim() !== '') return raw.trim()
  }
  return undefined
}

function asOfOf(row) {
  const millis = pickNumber(row, ['ts_millis', 'ts_ms', 'timestamp'])
  if (millis !== undefined) return new Date(millis > 1e12 ? millis : millis * 1000).toISOString()
  const text = pickString(row, ['datetime', 'trade_date', 'date'])
  if (text === undefined) return undefined
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString()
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

export function parseQuoteRow(row, symbol) {
  const close = pickNumber(row, ['close', 'last', 'latest', 'price'])
  if (close === undefined) return undefined
  let changePct = pickNumber(row, ['change_rate', 'change_pct', 'pct_chg', '涨跌幅'])
  if (changePct === undefined) {
    const previous = pickNumber(row, ['prev_close', 'pre_close', 'preclose', '昨收'])
    if (previous !== undefined && previous !== 0) changePct = ((close - previous) / previous) * 100
  }
  if (changePct !== undefined) changePct = Math.round(changePct * 10000) / 10000
  return {
    symbol,
    name: pickString(row, ['name', 'symbol_name', 'sec_name']),
    price: close,
    ...(changePct === undefined ? {} : { changePct }),
    ...(asOfOf(row) === undefined ? {} : { asOf: asOfOf(row) }),
    source: QUOTE_SOURCE,
  }
}

function filterFor(codes) {
  return `symbol_id IN [${codes.map(code => `"${code}"`).join(', ')}]`
}

/**
 * Create a quote service over the host `ftshareData` provider.
 * @param {{getData: () => any, ttlMs?: number, clock?: () => number}} options
 */
export function createQuoteService({ getData, ttlMs = 30_000, clock = Date.now }) {
  const cache = new Map()
  const inFlight = new Map()

  const fetchA = async (symbols, force) => {
    const wanted = new Map()
    for (const symbol of symbols) {
      const code = aShareCode(symbol)
      if (code !== undefined && !wanted.has(code)) wanted.set(code, symbol)
    }
    const codes = [...wanted.keys()]
    if (codes.length === 0) {
      return { ok: true, quotes: [], fetchedAt: new Date(clock()).toISOString(), skipped: true }
    }
    const key = codes.slice().sort().join(',')
    const cached = cache.get(key)
    if (!force && cached !== undefined && clock() - cached.at < ttlMs) {
      return { ...cached.value, cached: true }
    }
    if (inFlight.has(key)) return inFlight.get(key)
    const request = (async () => {
      const data = getData()
      if (data === undefined || typeof data.call !== 'function') {
        if (cached !== undefined) return { ...cached.value, stale: true }
        return { ok: false, error: 'quote_provider_unavailable', message: '行情服务未启用' }
      }
      let result
      try {
        result = await data.call('ft_v1_daec_stocks', {
          filter: filterFor(codes),
          page_size: Math.max(20, codes.length),
        })
      } catch (error) {
        if (cached !== undefined) return { ...cached.value, stale: true }
        return { ok: false, error: 'quote_fetch_failed', message: error instanceof Error ? error.message : String(error) }
      }
      if (!result?.ok || result.state === 'denied' || result.state === 'failed') {
        if (cached !== undefined) return { ...cached.value, stale: true }
        return {
          ok: false,
          error: 'quote_fetch_failed',
          message: result?.notice?.message ?? '行情接口不可用',
        }
      }
      const rows = flatten(result.rows ?? [])
      const byCode = new Map()
      for (const row of rows) {
        const code = pickString(row, ['symbol_id', 'symbol', 'code'])
        if (code === undefined) continue
        const normalized = code.slice(0, 6)
        const quote = parseQuoteRow(row, wanted.get(normalized) ?? normalized)
        if (quote !== undefined) byCode.set(normalized, quote)
      }
      const quotes = []
      for (const [code, symbol] of wanted) {
        const quote = byCode.get(code)
        if (quote !== undefined) quotes.push({ ...quote, symbol })
      }
      const value = {
        ok: true,
        quotes,
        fetchedAt: new Date(clock()).toISOString(),
        source: QUOTE_SOURCE,
      }
      cache.set(key, { at: clock(), value })
      return value
    })()
    inFlight.set(key, request)
    try {
      return await request
    } finally {
      inFlight.delete(key)
    }
  }

  return Object.freeze({
    async fetchQuotes(symbols, options = {}) {
      const unique = [...new Set((Array.isArray(symbols) ? symbols : [])
        .filter(symbol => typeof symbol === 'string')
        .map(symbol => symbol.trim())
        .filter(symbol => symbol !== ''))]
      if (unique.length === 0) return { ok: true, quotes: [], fetchedAt: new Date(clock()).toISOString() }
      return fetchA(unique, options.force === true)
    },
  })
}
