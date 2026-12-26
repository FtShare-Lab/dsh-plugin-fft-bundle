/**
 * Quote adapter for the watchlist. A-share snapshots use the free filtered
 * batch list; HK and US use the same dedicated daily-history interfaces the
 * K-line component uses (with the configured key). The latter are daily bars,
 * so their quote carries the latest close and is marked `daily`.
 */
const A_SHARE = /^(?:SH|SZ|BJ)?(\d{6})(?:\.(?:SH|SZ|BJ|XSHG|XSHE|BJSE))?$/iu
const HK_SYMBOL = /^(?:HK)?(\d{1,5})(?:\.(?:HK|HKG))?$/iu
const US_SYMBOL = /^([A-Z][A-Z0-9._-]{0,15})\.(?:US|NASDAQ|NYSE)$/iu
const A_SOURCE = 'ft_v1_daec_stocks'
const HK_SOURCE = 'ft_v2_hk_hk_candlesticks'
const US_SOURCE = 'ft_v1_eastmoney_us_stock_daily_ohlc'
const KEY_REQUIRED_CODE = 'FTSHARE_KEY_REQUIRED'
const KEY_REQUIRED_MESSAGE = '需要 FtShare Key，请在设置页配置后继续。'

/**
 * The shared FtShare layer denies locally when no Key is saved. Keep that
 * cause distinct from network/upstream failures so the panel can explain what
 * to do and skip gateway retry backoff.
 */
function keyRequiredOf(result) {
  return result?.notice?.code === KEY_REQUIRED_CODE || result?.reason === 'key_required'
}

export function aShareCode(symbol) {
  const match = A_SHARE.exec(String(symbol).trim())
  return match === null ? undefined : match[1]
}

export function hkCode(symbol) {
  const match = HK_SYMBOL.exec(String(symbol).trim())
  return match === null ? undefined : `${match[1].padStart(5, '0')}.HK`
}

export function usCode(symbol) {
  const match = US_SYMBOL.exec(String(symbol).trim())
  return match === null ? undefined : match[1].toUpperCase()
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

function dateOf(row) {
  const text = pickString(row, ['date', 'trade_date', 'datetime', 'time'])
  if (text !== undefined) {
    const match = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})/u.exec(text)
    if (match !== null) return `${match[1]}-${match[2]}-${match[3]}`
  }
  const millis = pickNumber(row, ['ts_millis', 'timestamp', 'ts'])
  if (millis === undefined) return undefined
  return new Date(millis > 1e12 ? millis : millis * 1000).toISOString().slice(0, 10)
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
  // `ft_v1_daec_stocks` returns change_rate as a ratio (e.g. -0.0059 = -0.59%).
  let changePct
  const rate = pickNumber(row, ['change_rate'])
  if (rate !== undefined) {
    changePct = rate * 100
  } else {
    changePct = pickNumber(row, ['change_pct', 'pct_chg', '涨跌幅'])
  }
  if (changePct === undefined) {
    const previous = pickNumber(row, ['prev_close', 'pre_close', 'preclose', '昨收'])
    if (previous !== undefined && previous !== 0) changePct = ((close - previous) / previous) * 100
  }
  if (changePct !== undefined) changePct = Math.round(changePct * 10000) / 10000
  const asOf = asOfOf(row)
  const quote = {
    symbol,
    name: pickString(row, ['name', 'symbol_name', 'sec_name']),
    price: close,
    ...(changePct === undefined ? {} : { changePct }),
    ...(asOf === undefined ? {} : { asOf }),
    source: A_SOURCE,
  }
  // Extra A-share snapshot fields used by the inline metrics and the detail card.
  // Every ratio from ft_v1_daec_stocks is a fraction and is exposed in percent.
  const ratios = {
    amplitude: ['amplitude'],
    turnoverRate: ['turnover_rate'],
    bidAsk: ['bid_ask_ratio'],
    d5: ['change_rate_day5'],
    d10: ['change_rate_day10'],
    d20: ['change_rate_day20'],
    d60: ['change_rate_day60'],
    d120: ['change_rate_day120'],
    ytd: ['change_rate_ytd'],
  }
  for (const [key, names] of Object.entries(ratios)) {
    const raw = pickNumber(row, names)
    if (raw !== undefined) quote[key] = Math.round(raw * 100 * 10000) / 10000
  }
  const numbers = {
    open: ['open'], high: ['high'], low: ['low'], avg: ['avg'], prevClose: ['prev_close'],
    change: ['change'], volume: ['volume'], turnover: ['turnover'], pe: ['pe_ttm'],
    marketCap: ['market_cap'], tradableCap: ['tradable_a_market_cap'], shares: ['shares'], floatShares: ['float_a_shares'],
  }
  for (const [key, names] of Object.entries(numbers)) {
    const value = pickNumber(row, names)
    if (value !== undefined) quote[key] = value
  }
  if (quote.change === undefined && quote.prevClose !== undefined) quote.change = Math.round((close - quote.prevClose) * 10000) / 10000
  const board = pickString(row, ['board'])
  const listingDate = pickString(row, ['listing_date'])
  const status = pickString(row, ['status'])
  if (board !== undefined) quote.board = board
  if (listingDate !== undefined) quote.listingDate = listingDate
  if (status !== undefined) quote.status = status
  if (typeof row.st === 'boolean') quote.st = row.st
  return quote
}

function parseDailyRows(rows, symbol, source) {
  const bars = []
  for (const row of flatten(rows)) {
    const date = dateOf(row)
    const close = pickNumber(row, ['close', 'close_price', '收盘'])
    if (date === undefined || close === undefined) continue
    bars.push({ date, close, row })
  }
  if (bars.length < 2) return undefined
  bars.sort((left, right) => left.date.localeCompare(right.date))
  const last = bars[bars.length - 1]
  const previous = bars[bars.length - 2]
  const changePct = previous.close === 0 ? undefined : Math.round(((last.close - previous.close) / previous.close) * 10000) / 100
  return {
    symbol,
    name: pickString(last.row, ['name', 'symbol_name', 'sec_name']),
    price: last.close,
    ...(changePct === undefined ? {} : { changePct }),
    asOf: last.date,
    daily: true,
    source,
  }
}

function dateInZone(millis, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(millis))
  return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}-${parts.find(part => part.type === 'day')?.value}`
}

function compactDate(date) {
  return date.replaceAll('-', '')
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
    if (codes.length === 0) return { ok: true, quotes: [], skipped: true, fetchedAt: new Date(clock()).toISOString() }
    const key = `a:${codes.slice().sort().join(',')}`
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
        const keyRequired = keyRequiredOf(result)
        if (cached !== undefined) {
          return {
            ...cached.value,
            stale: true,
            quotes: (cached.value.quotes ?? []).map(quote => ({ ...quote, stale: true })),
            ...(keyRequired ? { reason: 'key_required', message: result?.notice?.message ?? KEY_REQUIRED_MESSAGE } : {}),
          }
        }
        return {
          ok: false,
          error: keyRequired ? 'key_required' : 'quote_fetch_failed',
          message: result?.notice?.message ?? '行情接口不可用',
          ...(keyRequired ? { reason: 'key_required' } : {}),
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
        source: A_SOURCE,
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

  const fetchForeign = async (symbols, market, force) => {
    if (symbols.length === 0) return { ok: true, quotes: [], skipped: true, fetchedAt: new Date(clock()).toISOString() }
    const data = getData()
    if (data === undefined || typeof data.call !== 'function') {
      return { ok: false, error: 'quote_provider_unavailable', message: '行情服务未启用' }
    }
    const quotes = []
    const errors = []
    let keyRequired = false
    for (const symbol of symbols) {
      const key = `${market}:${symbol}`
      const cached = cache.get(key)
      if (!force && cached !== undefined && clock() - cached.at < ttlMs) {
        quotes.push({ ...cached.quote, cached: true })
        continue
      }
      if (inFlight.has(key)) {
        const quote = await inFlight.get(key)
        if (quote !== undefined) quotes.push(quote)
        continue
      }
      const request = (async () => {
        try {
          let result
          if (market === 'HK') {
            const until = dateInZone(clock(), 'Asia/Hong_Kong')
            const since = dateInZone(clock() - 45 * 86_400_000, 'Asia/Hong_Kong')
            result = await data.call(HK_SOURCE, {
              trade_code: hkCode(symbol),
              interval_unit: 'day',
              interval_value: 1,
              since_date: compactDate(since),
              until_date: compactDate(until),
              limit: 45,
              adjust_kind: 'none',
            })
          } else {
            // The US endpoint returns one page of the requested window; a
            // latest-only request can leave us on an old page. Walk recent
            // 3-day windows until two daily bars are available.
            const rows = []
            let dateCount = 0
            for (let attempt = 0; attempt < 4; attempt += 1) {
              const end = dateInZone(clock() - attempt * 3 * 86_400_000, 'America/New_York')
              const start = dateInZone(clock() - (attempt * 3 + 3) * 86_400_000, 'America/New_York')
              const page = await data.call(US_SOURCE, {
                stock_code: usCode(symbol),
                start_date: start,
                end_date: end,
                page_size: 200,
              })
              if (!page?.ok || page.state === 'denied' || page.state === 'failed') {
                if (keyRequiredOf(page)) keyRequired = true
                errors.push(page?.notice?.message ?? '行情接口不可用')
                break
              }
              const dates = new Set(flatten(page.rows ?? []).map(dateOf).filter(Boolean))
              rows.push(...(page.rows ?? []))
              dateCount = Math.max(dateCount, new Set(flatten(rows).map(dateOf).filter(Boolean)).size)
              if (dateCount >= 2) break
            }
            result = { ok: rows.length > 0, state: rows.length > 0 ? 'available' : 'failed', rows }
          }
          if (!result?.ok || result.state === 'denied' || result.state === 'failed') {
            if (keyRequiredOf(result)) keyRequired = true
            errors.push(result?.notice?.message ?? '行情接口不可用')
            return cached?.quote
          }
          const quote = parseDailyRows(result.rows ?? [], symbol, market === 'HK' ? HK_SOURCE : US_SOURCE)
          if (quote === undefined) {
            errors.push('没有足够的历史日线')
            return cached?.quote
          }
          cache.set(key, { at: clock(), quote })
          return quote
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error))
          return cached?.quote
        }
      })()
      inFlight.set(key, request)
      try {
        const quote = await request
        if (quote !== undefined) quotes.push(cached !== undefined && quote === cached.quote ? { ...quote, stale: true } : quote)
      } finally {
        inFlight.delete(key)
      }
    }
    if (quotes.length === 0 && errors.length > 0) {
      return {
        ok: false,
        error: keyRequired ? 'key_required' : 'quote_fetch_failed',
        message: errors[0],
        ...(keyRequired ? { reason: 'key_required' } : {}),
      }
    }
    return {
      ok: true,
      quotes,
      fetchedAt: new Date(clock()).toISOString(),
      source: market === 'HK' ? HK_SOURCE : US_SOURCE,
      ...(errors.length > 0 ? { notice: errors[0] } : {}),
      ...(keyRequired ? { reason: 'key_required', message: errors[0] ?? KEY_REQUIRED_MESSAGE } : {}),
    }
  }

  return Object.freeze({
    async fetchQuotes(symbols, options = {}) {
      const unique = [...new Set((Array.isArray(symbols) ? symbols : [])
        .filter(symbol => typeof symbol === 'string')
        .map(symbol => symbol.trim())
        .filter(symbol => symbol !== ''))]
      if (unique.length === 0) return { ok: true, quotes: [], fetchedAt: new Date(clock()).toISOString() }
      const a = unique.filter(symbol => aShareCode(symbol) !== undefined)
      const hk = unique.filter(symbol => aShareCode(symbol) === undefined && hkCode(symbol) !== undefined)
      const us = unique.filter(symbol => aShareCode(symbol) === undefined && hkCode(symbol) === undefined && usCode(symbol) !== undefined)
      const results = await Promise.all([
        fetchA(a, options.force === true),
        fetchForeign(hk, 'HK', options.force === true),
        fetchForeign(us, 'US', options.force === true),
      ])
      const quotes = results.flatMap(result => result.quotes ?? [])
      const failures = results.filter(result => result.ok === false)
      if (quotes.length === 0 && failures.length > 0 && results.every(result => result.ok === false || result.skipped === true)) {
        return results.find(result => result.reason === 'key_required') ?? failures[0]
      }
      const keyBlocked = results.find(result => result.reason === 'key_required')
      return {
        ok: true,
        quotes,
        fetchedAt: new Date(clock()).toISOString(),
        ...(results.some(result => result.cached === true) ? { cached: true } : {}),
        ...(results.some(result => result.stale === true) ? { stale: true } : {}),
        ...(failures.length > 0 ? { notice: failures[0].message } : {}),
        ...(keyBlocked !== undefined ? { reason: 'key_required', message: keyBlocked.message ?? KEY_REQUIRED_MESSAGE } : {}),
      }
    },
  })
}
