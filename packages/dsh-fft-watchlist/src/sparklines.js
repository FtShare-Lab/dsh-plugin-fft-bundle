/**
 * Sparkline data adapter for the watchlist.
 *
 * Paid v4-capable keys can batch A-share realtime minute bars. Free v1-only
 * keys have no A-share minute price series, so they degrade to a small,
 * lazily-loaded daily-close sparkline. No fabricated line is ever produced.
 */
import { aShareCode } from './quotes.js'
import { createHash } from 'node:crypto'

const INTRADAY_SOURCE = 'ft_v4_stock_realtime_minute_kline'
const DAILY_SOURCE = 'ft_v1_stock_candlesticks'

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

function timeOf(row) {
  const millis = pickNumber(row, ['ts_millis', 'timestamp', 'ts_ms', 'minute_ts', 'ts'])
  if (millis !== undefined) return millis > 1e12 ? millis : millis * 1000
  const text = pickString(row, ['datetime', 'time', 'minute', 'date', 'trade_date'])
  if (text !== undefined) return text
  return undefined
}

function rowCode(row) {
  const raw = pickString(row, ['symbol', 'symbol_id', 'code', 'stock_code', 'trade_code', 'ts_code', 'sec_code'])
  if (raw === undefined) return undefined
  const direct = aShareCode(raw)
  if (direct !== undefined) return direct
  const digits = /(\d{6})/u.exec(raw)
  return digits === null ? undefined : digits[1]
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

function downsample(points, max = 72) {
  if (points.length <= max) return points
  const out = []
  const step = (points.length - 1) / (max - 1)
  let previous = -1
  for (let index = 0; index < max; index += 1) {
    const at = Math.round(index * step)
    if (at !== previous) {
      out.push(points[at])
      previous = at
    }
  }
  return out
}

function roundPct(value) {
  return Math.round(value * 10000) / 10000
}

/**
 * @param {{getData: () => any, resolveKey?: () => Promise<string | undefined> | string | undefined, clock?: () => number, intradayTtlMs?: number, intradayFailureCooldownMs?: number, intradayBatchSize?: number, maxAnonymousNewPerRequest?: number, maxAnonymousNewPerDay?: number, maxKeyedNewPerRequest?: number, maxKeyedNewPerDay?: number, dailyLimit?: number}} options
 */
export function createSparklineService({
  getData,
  resolveKey,
  clock = Date.now,
  intradayTtlMs = 60_000,
  intradayFailureCooldownMs = 5 * 60_000,
  // The live v4 gateway silently returns only the first five symbols of a
  // larger batch even though its catalog advertises up to twenty.
  intradayBatchSize = 5,
  maxAnonymousNewPerRequest = 3,
  maxAnonymousNewPerDay = 20,
  maxKeyedNewPerRequest = 20,
  maxKeyedNewPerDay = 100,
  dailyLimit = 20,
} = {}) {
  const dailyCache = new Map()
  const intradayCache = new Map()
  let intradayDisabledDay = ''
  let intradayDisabledKeyId = ''
  let intradayRetryAfter = 0
  let intradayRetryKeyId = ''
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

  function validIntraday(symbol, day, now) {
    const cached = intradayCache.get(symbol)
    if (cached === undefined || cached.day !== day || now - cached.at >= intradayTtlMs) return undefined
    return cached.data
  }

  async function fetchDaily(symbol, day) {
    const cached = cachedDaily(symbol, day)
    if (cached !== undefined) return cached.data
    const data = getData()
    if (data === undefined || typeof data.call !== 'function') return undefined
    let line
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
      if (result?.ok && result.state !== 'denied' && result.state !== 'failed') {
        const bars = []
        for (const row of flatten(result.rows ?? [])) {
          const date = dateOf(row)
          const close = closeOf(row)
          if (date === undefined || close === undefined || close <= 0) continue
          bars.push({ date, close })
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
            asOf: pointList[pointList.length - 1].date,
            ...(first > 0 ? { changePct: roundPct(((last - first) / first) * 100) } : {}),
            source: DAILY_SOURCE,
          }
        }
      }
    } catch {
      line = undefined
    }
    dailyCache.set(symbol, { day, data: line ?? null })
    return line ?? null
  }

  async function fetchIntraday(symbols, wanted, day, now) {
    const data = getData()
    if (data === undefined || typeof data.call !== 'function') return { ok: false, lines: [], denied: false }
    const codeToSymbol = new Map()
    for (const symbol of symbols) {
      const code = aShareCode(symbol)
      if (code !== undefined) codeToSymbol.set(code, symbol)
    }
    let result
    try {
      result = await data.call(INTRADAY_SOURCE, { symbols })
    } catch {
      return { ok: false, lines: [], denied: false }
    }
    if (!result?.ok || result.state === 'denied' || result.state === 'failed') {
      const denied = result?.state === 'denied'
        || /403|permission|订阅|权限|未开通|unauthori[sz]ed/iu.test(`${result?.notice?.code ?? ''} ${result?.notice?.message ?? ''}`)
      return { ok: false, lines: [], denied }
    }
    const grouped = new Map()
    for (const row of flatten(result.rows ?? [])) {
      let code = rowCode(row)
      if (code === undefined && wanted.size === 1) code = [...wanted][0]
      if (code === undefined || !wanted.has(code)) continue
      const value = closeOf(row)
      if (value === undefined || value <= 0) continue
      if (!grouped.has(code)) grouped.set(code, [])
      grouped.get(code).push({ time: timeOf(row), value, order: grouped.get(code).length })
    }
    const lines = []
    for (const [code, rows] of grouped) {
      rows.sort((left, right) => {
        if (typeof left.time === 'number' && typeof right.time === 'number') return left.time - right.time
        if (left.time !== undefined && right.time !== undefined) {
          const compared = String(left.time).localeCompare(String(right.time))
          if (compared !== 0) return compared
        }
        return left.order - right.order
      })
      const values = rows.map(row => row.value)
      if (values.length < 2) continue
      const points = downsample(values)
      const symbol = codeToSymbol.get(code)
      if (symbol === undefined) continue
      const line = {
        symbol,
        kind: 'intraday',
        label: '分时',
        points,
        source: INTRADAY_SOURCE,
      }
      intradayCache.set(symbol, { day, at: now, data: line })
      lines.push(line)
    }
    return { ok: true, lines, denied: false }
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
      const keyId = key === null ? '' : createHash('sha256').update(key).digest('hex').slice(0, 16)
      const maxNewPerRequest = anonymous ? maxAnonymousNewPerRequest : maxKeyedNewPerRequest
      const maxNewPerDay = anonymous ? maxAnonymousNewPerDay : maxKeyedNewPerDay
      ensureBudgetDay(tier, day)
      const budget = budgets[tier]
      const lines = []
      const attempted = new Set()
      const remaining = []
      for (const symbol of unique) {
        const intraday = validIntraday(symbol, day, now)
        if (intraday !== undefined) {
          lines.push(intraday)
          attempted.add(symbol)
          continue
        }
        const daily = cachedDaily(symbol, day)
        if (daily !== undefined) {
          attempted.add(symbol)
          if (daily.data !== undefined && daily.data !== null) lines.push(daily.data)
          continue
        }
        remaining.push(symbol)
      }
      let mode = lines.some(line => line.kind === 'intraday') ? 'intraday' : lines.some(line => line.kind === 'daily') ? 'daily' : 'none'
      let intradayWorked = false
      const intradayDenied = intradayDisabledDay === day && intradayDisabledKeyId === keyId
      const intradayCoolingDown = intradayRetryAfter > now && intradayRetryKeyId === keyId
      if (remaining.length > 0 && !anonymous && !intradayDenied && !intradayCoolingDown) {
        for (let offset = 0; offset < remaining.length && offset < 20; offset += intradayBatchSize) {
          const batch = remaining.slice(offset, offset + intradayBatchSize)
          const wanted = new Set(batch.map(symbol => aShareCode(symbol)))
          const result = await fetchIntraday(batch, wanted, day, now)
          if (result.denied) {
            intradayDisabledDay = day
            intradayDisabledKeyId = keyId
            break
          }
          if (!result.ok) {
            intradayRetryAfter = now + intradayFailureCooldownMs
            intradayRetryKeyId = keyId
            break
          }
          intradayRetryAfter = 0
          intradayRetryKeyId = ''
          intradayWorked = true
          for (const line of result.lines) lines.push(line)
          // A successful chunk is authoritative: symbols without minute bars
          // stay hidden instead of triggering single-symbol daily fallbacks.
          for (const symbol of batch) attempted.add(symbol)
          mode = 'intraday'
        }
      }
      if (!intradayWorked) {
        let fetchedThisRequest = 0
        for (const symbol of remaining) {
          if (attempted.has(symbol)) continue
          if (fetchedThisRequest >= maxNewPerRequest) break
          const data = getData()
          if (data === undefined || typeof data.call !== 'function') {
            attempted.add(symbol)
            continue
          }
          if (cachedDaily(symbol, day) === undefined && budget.used >= maxNewPerDay) {
            attempted.add(symbol)
            continue
          }
          attempted.add(symbol)
          fetchedThisRequest += 1
          if (cachedDaily(symbol, day) === undefined) budget.used += 1
          const line = await fetchDaily(symbol, day)
          if (line !== undefined && line !== null) lines.push(line)
        }
        if (fetchedThisRequest > 0) mode = 'daily'
      }
      const deferred = unique.filter(symbol => !attempted.has(symbol))
      return {
        ok: true,
        sparklines: lines,
        attempted: [...attempted],
        deferred,
        mode,
        tier,
        fetchedAt: new Date(now).toISOString(),
      }
    },
  })
}
