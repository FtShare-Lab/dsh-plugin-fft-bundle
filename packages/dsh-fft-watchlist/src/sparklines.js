/**
 * Sparkline data adapter for the watchlist.
 *
 * Every tier uses the v1 daily candlestick interface. The star track is always
 * a forward-adjusted 20-trading-day close line labelled 日线; paid-key v4
 * intraday probing is intentionally not used.
 */
import { aShareCode } from './quotes.js'

const DAILY_SOURCE = 'ft_v1_stock_candlesticks'
const KEY_REQUIRED_CODE = 'FTSHARE_KEY_REQUIRED'
const KEY_REQUIRED_MESSAGE = '需要 FtShare Key，请在设置页配置后继续。'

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

function closeOf(row) {
  return pickNumber(row, ['close', 'price', 'last', 'latest', 'close_price', '收盘'])
}

function volumeOf(row) {
  return pickNumber(row, ['volume', 'vol', '成交量'])
}

function dateOf(row) {
  const text = pickString(row, ['date', 'trade_date', 'datetime', 'time', 'day'])
  if (text !== undefined) {
    const match = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})/u.exec(text)
    if (match !== null) return `${match[1]}-${match[2]}-${match[3]}`
    return text
  }
  const millis = pickNumber(row, ['ts_millis', 'timestamp', 'ts_ms', 'ts'])
  if (millis === undefined) return undefined
  return new Date(millis > 1e12 ? millis : millis * 1000).toISOString().slice(0, 10)
}

function zoneDay(millis) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(millis))
  return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}-${parts.find(part => part.type === 'day')?.value}`
}

function roundPct(value) {
  return Math.round(value * 10000) / 10000
}

/**
 * @param {{getData: () => any, resolveKey?: () => Promise<string | undefined> | string | undefined, clock?: () => number, maxAnonymousNewPerRequest?: number, maxAnonymousNewPerDay?: number, maxKeyedNewPerRequest?: number, maxKeyedNewPerDay?: number, dailyLimit?: number}} options
 */
export function createSparklineService({
  getData,
  resolveKey,
  clock = Date.now,
  maxAnonymousNewPerRequest = 3,
  maxAnonymousNewPerDay = 20,
  maxKeyedNewPerRequest = 20,
  maxKeyedNewPerDay = 100,
  dailyLimit = 20,
} = {}) {
  const dailyCache = new Map()
  const budgets = {
    anonymous: { day: '', used: 0 },
    keyed: { day: '', used: 0 },
  }

  function ensureBudgetDay(tier, day) {
    const budget = budgets[tier]
    if (budget.day !== day) {
      budget.day = day
      budget.used = 0
    }
  }

  function cachedDaily(symbol, day) {
    const cached = dailyCache.get(symbol)
    if (cached === undefined || cached.day !== day) return undefined
    return cached
  }

  async function fetchDaily(symbol, day) {
    const cached = cachedDaily(symbol, day)
    if (cached !== undefined) return { line: cached.data }
    const data = getData()
    if (data === undefined || typeof data.call !== 'function') return { line: undefined }
    let line
    let keyRequired = false
    let keyMessage
    try {
      const result = await data.call(DAILY_SOURCE, {
        symbol,
        interval_unit: 'Day',
        interval_value: 1,
        until_ts_millis: clock(),
        limit: dailyLimit,
        // The v1 gateway accepts lowercase variants; `Forward` is rejected.
        adjust_kind: 'forward',
      })
      if (result?.notice?.code === KEY_REQUIRED_CODE || result?.reason === 'key_required') {
        keyRequired = true
        keyMessage = result.notice?.message
      } else if (result?.ok && result.state !== 'denied' && result.state !== 'failed') {
        const bars = []
        for (const row of flatten(result.rows ?? [])) {
          const date = dateOf(row)
          const close = closeOf(row)
          if (date === undefined || close === undefined || close <= 0) continue
          bars.push({ date, close, volume: volumeOf(row) })
        }
        bars.sort((left, right) => left.date.localeCompare(right.date))
        const pointList = bars.slice(-dailyLimit)
        if (pointList.length >= 2) {
          const first = pointList[0].close
          const last = pointList[pointList.length - 1].close
          line = {
            symbol,
            kind: 'daily',
            label: '日线',
            points: pointList.map(point => point.close),
            dates: pointList.map(point => point.date),
            // Same cached daily bars feed the 20-day volume columns; no extra FTsHare call.
            ...(pointList.some(point => point.volume !== undefined) ? { volumes: pointList.map(point => point.volume ?? 0) } : {}),
            asOf: pointList[pointList.length - 1].date,
            ...(first > 0 ? { changePct: roundPct(((last - first) / first) * 100) } : {}),
            source: DAILY_SOURCE,
          }
        }
      }
    } catch {
      line = undefined
    }
    // A missing Key is configuration state, not a transient fetch failure:
    // never cache the hole, so the same session recovers after Key setup.
    if (keyRequired) return { keyRequired: true, message: keyMessage }
    dailyCache.set(symbol, { day, data: line ?? null })
    return { line: line ?? null }
  }

  return Object.freeze({
    async fetchSparklines(symbols) {
      const unique = []
      const seen = new Set()
      for (const raw of Array.isArray(symbols) ? symbols : []) {
        if (typeof raw !== 'string') continue
        const symbol = raw.trim()
        if (symbol === '' || seen.has(symbol) || aShareCode(symbol) === undefined) continue
        seen.add(symbol)
        unique.push(symbol)
      }
      const now = clock()
      const day = zoneDay(now)
      let key = null
      if (typeof resolveKey === 'function') {
        try {
          const resolved = await resolveKey()
          if (typeof resolved === 'string' && resolved.trim() !== '') key = resolved.trim()
        } catch {
          key = null
        }
      }
      const anonymous = key === null
      const tier = anonymous ? 'anonymous' : 'keyed'
      const maxNewPerRequest = anonymous ? maxAnonymousNewPerRequest : maxKeyedNewPerRequest
      const maxNewPerDay = anonymous ? maxAnonymousNewPerDay : maxKeyedNewPerDay
      ensureBudgetDay(tier, day)
      const budget = budgets[tier]
      const lines = []
      const attempted = new Set()
      const remaining = []
      for (const symbol of unique) {
        const cached = cachedDaily(symbol, day)
        if (cached !== undefined) {
          attempted.add(symbol)
          if (cached.data !== undefined && cached.data !== null) lines.push(cached.data)
          continue
        }
        remaining.push(symbol)
      }
      let fetchedThisRequest = 0
      let keyBlockedMessage
      for (const symbol of remaining) {
        if (fetchedThisRequest >= maxNewPerRequest) break
        const data = getData()
        if (data === undefined || typeof data.call !== 'function') {
          attempted.add(symbol)
          continue
        }
        if (budget.used >= maxNewPerDay) {
          attempted.add(symbol)
          continue
        }
        attempted.add(symbol)
        fetchedThisRequest += 1
        budget.used += 1
        const fetched = await fetchDaily(symbol, day)
        if (fetched.keyRequired === true) {
          // Do not mark the denied symbol as requested in the client and do
          // not spend the local defensive budget for a call that never went out.
          attempted.delete(symbol)
          budget.used = Math.max(0, budget.used - 1)
          keyBlockedMessage = fetched.message ?? KEY_REQUIRED_MESSAGE
          break
        }
        if (fetched.line !== undefined && fetched.line !== null) lines.push(fetched.line)
      }
      if (keyBlockedMessage !== undefined) {
        return {
          ok: false,
          error: 'key_required',
          reason: 'key_required',
          message: keyBlockedMessage,
          sparklines: lines,
          attempted: [...attempted],
          deferred: unique.filter(symbol => !attempted.has(symbol)),
          mode: 'daily',
          tier,
          fetchedAt: new Date(now).toISOString(),
        }
      }
      return {
        ok: true,
        sparklines: lines,
        attempted: [...attempted],
        deferred: unique.filter(symbol => !attempted.has(symbol)),
        mode: 'daily',
        tier,
        fetchedAt: new Date(now).toISOString(),
      }
    },
  })
}
