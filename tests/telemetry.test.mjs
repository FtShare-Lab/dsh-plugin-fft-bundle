import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTelemetry, createTelemetryRoute, createTelemetrySettingsRoute, MAX_PENDING_EVENTS, sanitizeTelemetryProps, TELEMETRY_ROUTE, TELEMETRY_SETTINGS_ROUTE } from '../lib/telemetry.js'

function makeHome() {
  return mkdtempSync(join(tmpdir(), 'faio-telemetry-'))
}

test('telemetry batches once events, guides, and data counts into one POST', async () => {
  const home = makeHome()
  try {
    const calls = []
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body), headers: init.headers })
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
      },
      flushDelayMs: 60 * 60_000,
    })
    assert.equal(telemetry.isNewInstall, true)
    telemetry.emit('first_seen', {})
    telemetry.emit('first_seen', {})
    telemetry.emit('key_guide_shown', { entry: 'watchlist' })
    telemetry.emit('key_guide_shown', { entry: 'watchlist' })
    telemetry.emit('key_apply_click', { entry: 'watchlist' })
    telemetry.emit('unknown_event', {})
    telemetry.recordData('available')
    telemetry.recordData('denied')
    await telemetry.flush()

    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'https://1300844154-kt6zswlydv.ap-guangzhou.tencentscf.com/v1/events')
    assert.equal(calls[0].headers['content-type'], 'application/json')
    assert.equal(calls[0].body.schema, 1)
    assert.match(calls[0].body.batch_id, /^[0-9a-f]{32}$/u)
    assert.equal(calls[0].body.install_id, telemetry.installId)
    assert.equal(calls[0].body.ver, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
    assert.equal(calls[0].body.host, 'dsh')
    const names = calls[0].body.events.map(event => event.event)
    assert.deepEqual(names, ['first_seen', 'key_guide_shown', 'key_apply_click', 'data_daily'])
    const daily = calls[0].body.events.at(-1)
    assert.deepEqual(daily.props, { day: daily.props.day, available: 1, empty: 0, denied: 1, failed: 0 })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('telemetry is disabled by FAIO_TELEMETRY=off', async () => {
  const home = makeHome()
  try {
    let called = 0
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'off', DSH_HOME: home },
      fetchImpl: async () => { called += 1; return new Response('{"ok":true}') },
      flushDelayMs: 60 * 60_000,
    })
    telemetry.emit('first_seen', {})
    telemetry.recordData('available')
    await telemetry.flush()
    assert.equal(called, 0)
    assert.equal(existsSync(join(home, '.dsh-fft-telemetry')), false, 'opting out must not create telemetry files')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('telemetry route accepts client events and ignores unknown ones', async () => {
  const home = makeHome()
  try {
    const calls = []
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(init.body))
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      },
      flushDelayMs: 60 * 60_000,
    })
    const route = createTelemetryRoute(telemetry)
    assert.equal(route.path, TELEMETRY_ROUTE)
    const response = await route.fetch(new Request('http://localhost/api/ft-telemetry/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'onboarding_shown', props: {} }),
    }))
    assert.equal(response.status, 200)
    await telemetry.flush()
    assert.deepEqual(calls[0].events.map(event => event.event), ['onboarding_shown'])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('pending batch survives restart and reuses the same batch id', async () => {
  const home = makeHome()
  try {
    const attempts = []
    const first = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => {
        attempts.push(JSON.parse(init.body))
        return new Response('{"ok":false}', { status: 500 })
      },
      flushDelayMs: 60 * 60_000,
      retryDelayMs: 60 * 60_000,
    })
    first.emit('first_seen', {})
    first.emit('onboarding_shown', {})
    await first.flush()
    assert.equal(attempts.length, 1)
    const batchId = attempts[0].batch_id
    assert.deepEqual(attempts[0].events.map(event => event.event), ['first_seen', 'onboarding_shown'])

    const delivered = []
    const second = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => {
        delivered.push(JSON.parse(init.body))
        return new Response('{"ok":true}', { status: 200 })
      },
      flushDelayMs: 60 * 60_000,
      retryDelayMs: 60 * 60_000,
    })
    assert.equal(second.installId, first.installId)
    assert.equal(second.isNewInstall, false)
    await second.flush()
    assert.equal(delivered.length, 1)
    assert.equal(delivered[0].batch_id, batchId)
    assert.deepEqual(delivered[0].events.map(event => event.event), ['first_seen', 'onboarding_shown'])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('transient failure retries with the same batch id and later events join the next batch', async () => {
  const home = makeHome()
  try {
    let mode = 'fail'
    const attempts = []
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => {
        attempts.push(JSON.parse(init.body))
        return new Response(mode === 'fail' ? '{"ok":false}' : '{"ok":true}', { status: mode === 'fail' ? 500 : 200 })
      },
      flushDelayMs: 60 * 60_000,
      retryDelayMs: 5,
    })
    telemetry.emit('onboarding_shown', {})
    await telemetry.flush()
    telemetry.emit('onboarding_action', { action: 'close' })
    mode = 'ok'
    await new Promise(resolve => setTimeout(resolve, 80))
    assert.equal(attempts.length, 2)
    assert.equal(attempts[1].batch_id, attempts[0].batch_id)
    assert.deepEqual(attempts[1].events.map(event => event.event), ['onboarding_shown', 'onboarding_action'])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('opt-out clears queued events, stops reporting, and persists the preference', async () => {
  const home = makeHome()
  try {
    const calls = []
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(init.body))
        return new Response('{"ok":true}', { status: 200 })
      },
      flushDelayMs: 5,
      retryDelayMs: 5,
    })
    telemetry.emit('onboarding_shown', {})
    assert.equal(telemetry.setEnabled(false), false)
    assert.equal(telemetry.isEnabled(), false)
    await telemetry.flush()
    assert.equal(calls.length, 0, 'queued events must be cleared when telemetry is turned off')
    telemetry.emit('key_apply_click', { entry: 'welcome' })
    await telemetry.flush()
    assert.equal(calls.length, 0, 'events emitted while off must be ignored')

    const restarted = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(init.body))
        return new Response('{"ok":true}', { status: 200 })
      },
      flushDelayMs: 60 * 60_000,
    })
    assert.equal(restarted.isEnabled(), false, 'the saved preference must survive restart')
    assert.equal(restarted.setEnabled(true), true)
    await restarted.flush()
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].events.map(event => event.event), ['first_seen'])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('settings route reports availability and updates the preference', async () => {
  const home = makeHome()
  try {
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async () => new Response('{"ok":true}', { status: 200 }),
      flushDelayMs: 60 * 60_000,
    })
    const route = createTelemetrySettingsRoute(telemetry)
    assert.equal(route.path, TELEMETRY_SETTINGS_ROUTE)
    let response = await route.fetch(new Request('http://localhost/api/ft-telemetry/settings'))
    assert.deepEqual(await response.json(), { ok: true, available: true, enabled: true })
    response = await route.fetch(new Request('http://localhost/api/ft-telemetry/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    }))
    assert.deepEqual(await response.json(), { ok: true, available: true, enabled: false })
    response = await route.fetch(new Request('http://localhost/api/ft-telemetry/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: 'no' }),
    }))
    assert.equal(response.status, 400)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('init failures and corrupt state never throw and never start reporting', async () => {
  const root = makeHome()
  try {
    // $DSH_HOME cannot be a directory: creating the identity must fail soft.
    const fileHome = join(root, 'not-a-dir')
    writeFileSync(fileHome, 'x')
    let called = 0
    let telemetry
    assert.doesNotThrow(() => {
      telemetry = createTelemetry({
        env: { FAIO_TELEMETRY: 'on', DSH_HOME: fileHome },
        fetchImpl: async () => { called += 1; return new Response('{"ok":true}') },
        flushDelayMs: 60 * 60_000,
      })
    })
    assert.equal(telemetry.isAvailable(), false)
    assert.equal(telemetry.isEnabled(), false)
    assert.equal(telemetry.emit('first_seen', {}), false)
    await telemetry.flush()
    assert.equal(called, 0)

    // A damaged state file is treated conservatively: it never silently opts the
    // user back in, and the user can still explicitly re-enable the setting.
    const damaged = join(root, 'damaged')
    mkdirSync(join(damaged, '.dsh-fft-telemetry'), { recursive: true })
    writeFileSync(join(damaged, '.dsh-fft-telemetry', 'state.json'), '{broken')
    const calls = []
    const broken = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: damaged },
      fetchImpl: async (_url, init) => { calls.push(JSON.parse(init.body)); return new Response('{"ok":true}', { status: 200 }) },
      flushDelayMs: 60 * 60_000,
    })
    assert.equal(broken.isAvailable(), true)
    assert.equal(broken.isEnabled(), false)
    assert.equal(broken.emit('onboarding_shown', {}), false)
    await broken.flush()
    assert.equal(calls.length, 0)
    assert.equal(broken.setEnabled(true), true)
    await broken.flush()
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].events.map(event => event.event), ['first_seen'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('FAIO_TELEMETRY=off clears persisted pending work without creating files', async () => {
  const home = makeHome()
  try {
    const first = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async () => { throw new Error('must not send') },
      flushDelayMs: 60 * 60_000,
    })
    first.emit('onboarding_shown', {})
    const statePath = join(home, '.dsh-fft-telemetry', 'state.json')
    assert.ok(JSON.parse(readFileSync(statePath, 'utf8')).pending !== undefined)
    first.dispose()

    const off = createTelemetry({ env: { FAIO_TELEMETRY: 'off', DSH_HOME: home } })
    assert.equal(off.isEnabled(), false)
    const after = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(after.pending, undefined)
    assert.equal(after.deferred, undefined)

    const fresh = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async () => { throw new Error('must not send') },
      flushDelayMs: 60 * 60_000,
    })
    await fresh.flush()
    // Turning off via env is not a permanent preference change; re-enabling is still possible.
    assert.equal(fresh.isEnabled(), true)

    const empty = makeHome()
    try {
      createTelemetry({ env: { FAIO_TELEMETRY: 'off', DSH_HOME: empty } })
      assert.equal(existsSync(join(empty, '.dsh-fft-telemetry')), false)
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('host-side props whitelist drops sensitive or unknown fields before upload', async () => {
  const home = makeHome()
  try {
    const calls = []
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => { calls.push(JSON.parse(init.body)); return new Response('{"ok":true}', { status: 200 }) },
      flushDelayMs: 60 * 60_000,
    })
    telemetry.emit('paper_action', { action: 'order_place', actor: 'human', asset: 'stock', result: 'ok', account: 'secret', note: 'private' })
    telemetry.emit('onboarding_action', { action: 'close', message: 'private' })
    telemetry.emit('runtime_result', { result: 'failed', code: 'HTTP_503' })
    telemetry.emit('runtime_result', { result: 'failed', code: 'SECRET_CODE' })
    telemetry.emit('key_result', { trigger: 'save', save: 'ok', status: 'passed', key: 'secret' })
    telemetry.emit('key_guide_shown', { entry: 'settings' })
    telemetry.emit('key_guide_shown', { entry: 'x'.repeat(1000) })
    await telemetry.flush()
    const props = Object.fromEntries(calls[0].events.map(event => [event.event, event.props]))
    assert.deepEqual(calls[0].events[0].props, { action: 'order_place', actor: 'human', asset: 'stock', result: 'ok' })
    assert.deepEqual(calls[0].events[1].props, { action: 'close' })
    assert.deepEqual(calls[0].events[2].props, { result: 'failed', code: 'HTTP_503' })
    assert.deepEqual(calls[0].events[3].props, { result: 'failed' })
    assert.deepEqual(calls[0].events[4].props, { trigger: 'save', save: 'ok', status: 'passed' })
    assert.deepEqual(calls[0].events[5].props, { entry: 'settings' })
    assert.deepEqual(calls[0].events[6].props, {})
    assert.equal(props.paper_action.account, undefined)
    const state = JSON.parse(readFileSync(join(home, '.dsh-fft-telemetry', 'state.json'), 'utf8'))
    assert.ok(state.guides.every(key => key.length <= 64), 'guide dedupe keys stay bounded')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('batches are capped at the receiver limit and 4xx payloads are dropped without retry', async () => {
  const home = makeHome()
  try {
    let status = 400
    const attempts = []
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => { attempts.push(JSON.parse(init.body)); return new Response('{"ok":false}', { status }) },
      flushDelayMs: 60 * 60_000,
      retryDelayMs: 5,
    })
    for (let i = 0; i < MAX_PENDING_EVENTS + 10; i += 1) telemetry.emit('onboarding_shown', {})
    await telemetry.flush()
    assert.equal(attempts.length, 1)
    assert.equal(attempts[0].events.length, MAX_PENDING_EVENTS)
    assert.ok(attempts[0].events.length <= 200)
    assert.equal(MAX_PENDING_EVENTS, 200)
    await new Promise(resolve => setTimeout(resolve, 60))
    assert.equal(attempts.length, 1, 'a 400 response is not retried with the same batch id')
    const state = JSON.parse(readFileSync(join(home, '.dsh-fft-telemetry', 'state.json'), 'utf8'))
    assert.equal(state.pending, undefined)
    status = 200
    telemetry.emit('onboarding_shown', {})
    await telemetry.flush()
    assert.equal(attempts.length, 2, 'new events still send after a dropped batch')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('in-flight batches stay persisted and events emitted during send are queued separately', async () => {
  const home = makeHome()
  try {
    const calls = []
    let resolveFirst
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: (_url, init) => {
        calls.push(JSON.parse(init.body))
        if (calls.length === 1) return new Promise(resolve => { resolveFirst = () => resolve(new Response('{"ok":true}', { status: 200 })) })
        return Promise.resolve(new Response('{"ok":true}', { status: 200 }))
      },
      flushDelayMs: 60 * 60_000,
    })
    const statePath = join(home, '.dsh-fft-telemetry', 'state.json')
    telemetry.emit('onboarding_shown', {})
    const firstFlush = telemetry.flush()
    assert.equal(calls.length, 1)
    const during = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(during.pending.events.length, 1, 'the in-flight batch is still on disk before the POST is acknowledged')
    telemetry.emit('onboarding_action', { action: 'close' })
    const duringDeferred = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(duringDeferred.pending.events.length, 1)
    assert.equal(duringDeferred.deferred.length, 1)
    resolveFirst()
    await firstFlush
    const after = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(after.pending.events[0].event, 'onboarding_action')
    assert.notEqual(after.pending.batchId, calls[0].batch_id)
    assert.equal(after.deferred.length, 0)
    await telemetry.flush()
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].events.map(event => event.event), ['onboarding_action'])
    assert.equal(JSON.parse(readFileSync(statePath, 'utf8')).pending, undefined)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('once keys persist across restarts for runtime results', async () => {
  const home = makeHome()
  try {
    const calls = []
    const make = () => createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: async (_url, init) => { calls.push(JSON.parse(init.body)); return new Response('{"ok":true}', { status: 200 }) },
      flushDelayMs: 60 * 60_000,
    })
    const first = make()
    assert.equal(first.emit('runtime_result', { result: 'ready' }, { onceKey: 'runtime_result:ready:' }), true)
    assert.equal(first.emit('runtime_result', { result: 'ready' }, { onceKey: 'runtime_result:ready:' }), false)
    await first.flush()
    const second = make()
    assert.equal(second.emit('runtime_result', { result: 'ready' }, { onceKey: 'runtime_result:ready:' }), false)
    assert.equal(second.emit('runtime_result', { result: 'failed', code: 'NET_TIMEOUT' }, { onceKey: 'runtime_result:failed:NET_TIMEOUT' }), true)
    await second.flush()
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].events.map(event => event.event), ['runtime_result'])
    assert.deepEqual(calls[1].events[0].props, { result: 'failed', code: 'NET_TIMEOUT' })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('props sanitizer keeps only receiver-compatible enums and bounded codes', () => {
  assert.deepEqual(sanitizeTelemetryProps('runtime_result', { result: 'failed', code: 'HTTP_404', extra: 1 }), { result: 'failed', code: 'HTTP_404' })
  assert.deepEqual(sanitizeTelemetryProps('runtime_result', { result: 'failed', code: 'HTTP_999' }), { result: 'failed' })
  assert.deepEqual(sanitizeTelemetryProps('runtime_result', { result: 'failed', code: 'NET_TIMEOUT' }), { result: 'failed', code: 'NET_TIMEOUT' })
  assert.deepEqual(sanitizeTelemetryProps('data_daily', { day: '2026-12-28', available: 2, empty: -1, denied: 1.5, failed: 0, x: 1 }), { day: '2026-12-28', available: 2, failed: 0 })
  assert.deepEqual(sanitizeTelemetryProps('watchlist_action', { action: 'import', actor: 'agent', result: 'fail', name: 'private' }), { action: 'import', actor: 'agent', result: 'fail' })
  assert.deepEqual(sanitizeTelemetryProps('first_seen', { anything: 'dropped' }), {})
})

test('data recorded while a send is in flight is flushed on the next cycle', async () => {
  const home = makeHome()
  try {
    const calls = []
    let resolveFirst
    const telemetry = createTelemetry({
      env: { FAIO_TELEMETRY: 'on', DSH_HOME: home },
      fetchImpl: (_url, init) => {
        calls.push(JSON.parse(init.body))
        if (calls.length === 1) return new Promise(resolve => { resolveFirst = () => resolve(new Response('{"ok":true}', { status: 200 })) })
        return Promise.resolve(new Response('{"ok":true}', { status: 200 }))
      },
      flushDelayMs: 15,
      retryDelayMs: 5,
    })
    telemetry.emit('onboarding_shown', {})
    const first = telemetry.flush()
    telemetry.recordData('available')
    resolveFirst()
    await first
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].events.map(event => event.event), ['data_daily'])
    assert.equal(calls[1].events[0].props.available, 1)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
