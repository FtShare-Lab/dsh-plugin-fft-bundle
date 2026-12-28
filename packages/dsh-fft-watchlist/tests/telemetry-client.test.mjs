import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const source = readFileSync(new URL('./src/client/index.js', root), 'utf8')
const built = readFileSync(new URL('./lib/client.js', root), 'utf8')
const slice = (from, to) => {
  const start = source.indexOf(from)
  const end = source.indexOf(to, start)
  assert.ok(start >= 0 && end > start, `missing slice: ${from}`)
  return source.slice(start, end)
}

test('watchlist client build ships telemetry instrumentation', () => {
  assert.equal(built, source, 'lib/client.js must be rebuilt from src')
})

test('watchlist_open is reported on tab visibility, not only on the bottom-bar click', () => {
  const open = slice('function openWatchlistTab', 'function currentSessionId')
  assert.ok(!open.includes("dispatchTelemetry('watchlist_open'"), 'openWatchlistTab misses right-sidebar guide openings')
  const tab = slice('function WatchlistTab', 'function WatchlistGlyph')
  assert.match(tab, /const tabVisible = tabInfo\?\.tab\?\.visible !== false/)
  assert.match(tab, /useEffect\(\(\) => \{\s*if \(tabVisible\) dispatchTelemetry\('watchlist_open', \{\}\)\s*\}, \[tabVisible\]\)/)
})

test('every human sort choice reports reorder exactly once', () => {
  const sort = slice('const applySort = async next => {', 'const reportActionFail')
  assert.match(sort, /next === 'name_asc' \|\| next === 'name_desc'/)
  assert.equal((sort.match(/dispatchTelemetry\('watchlist_action'/g) ?? []).length, 1)
  assert.match(sort, /action: 'reorder', actor: 'human'/)
  assert.match(sort, /result: ok \? 'ok' : 'fail'/)
  assert.ok(!sort.includes("saveState(nextState, 'reorder')"), 'saveState must not emit a second reorder')
})

test('human validation failures are reported with the same fail result as agent tools', () => {
  const actions = slice('const addSearchHit', 'const deletingGroup')
  assert.ok((actions.match(/reportActionFail\('add'\)/g) ?? []).length >= 2, 'duplicate and limit failures for add')
  assert.ok((actions.match(/reportActionFail\(groupAction\)/g) ?? []).length >= 3, 'empty/duplicate/limit group failures')
  assert.match(source, /const reportActionFail = action => dispatchTelemetry\('watchlist_action', \{ action, actor: 'human', result: 'fail' \}\)/)
})

test('dispatchTelemetry is guarded against missing or throwing window events', () => {
  const fnMatch = source.match(/function dispatchTelemetry\(event, props = \{\}\) \{[\s\S]*?\n    \}/)
  assert.ok(fnMatch, 'dispatchTelemetry helper not found')
  const make = (win, Ctor) => new Function('window', 'CustomEvent', `${fnMatch[0]}; return dispatchTelemetry`)(win, Ctor)
  const seen = []
  class EventCtor { constructor(type, init) { this.type = type; this.detail = init.detail } }
  make({ dispatchEvent: event => seen.push(event) }, EventCtor)('watchlist_open', {})
  assert.deepEqual(seen.map(event => ({ type: event.type, detail: event.detail })), [
    { type: 'dsh-ft:telemetry', detail: { event: 'watchlist_open', props: {} } },
  ])
  assert.doesNotThrow(() => make(undefined, EventCtor)('watchlist_open'))
  assert.doesNotThrow(() => make({ dispatchEvent: () => { throw new Error('bridge down') } }, EventCtor)('watchlist_open'))
})
