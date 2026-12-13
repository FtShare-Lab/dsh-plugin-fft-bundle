/**
 * The runtime route is the browser card's only link to the host. These tests
 * keep the read path offline: a missing environment must report `missing`, not
 * fail the route, and unsupported methods must be rejected without starting a
 * preparation job.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRuntimeRoute, RUNTIME_ROUTE } from '../lib/index.js'
import { DEFAULT_PYTHON_SOURCE, OFFICIAL_PYTHON_SOURCE } from '../lib/runtime.js'

function isolated() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-route-'))
  process.env.DSH_HOME = join(root, 'home')
  process.env.DSH_KLINE_CACHE_DIR = join(root, 'kline')
  delete process.env.DSH_KLINE_VENV
  delete process.env.DSH_KLINE_PYTHON
  return root
}

describe('runtime route', () => {
  it('exposes the exact path and methods the card uses', () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    assert.equal(route.path, RUNTIME_ROUTE)
    assert.deepEqual(route.methods, ['GET', 'POST'])
    assert.equal(route.requestBody, 'buffered')
  })

  it('reports a missing runtime as data instead of an HTTP failure', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const response = await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`))
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.ok, true)
    assert.equal(body.status.phase, 'missing')
    assert.equal(body.status.step, 0)
  })

  it('reports whether a key is saved, and stays silent when nobody can say', async () => {
    isolated()
    const base = new URL('../lib/index.js', import.meta.url).href
    const status = async route => (await (await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`))).json()).status

    const withKey = createRuntimeRoute({
      get: name => name === 'ftshareSettings' ? { apiKey: { describe: async () => ({ configured: true }) } } : undefined,
    }, base)
    assert.equal((await status(withKey)).apiKeyConfigured, true)

    // No settings plugin, no apiKey namespace, or a throwing read: the field is
    // simply absent, and the card keeps its default sentence.
    assert.equal('apiKeyConfigured' in await status(createRuntimeRoute({}, base)), false)
    const broken = createRuntimeRoute({
      get: () => ({ apiKey: { describe: async () => { throw new Error('nope') } } }),
    }, base)
    assert.equal('apiKeyConfigured' in await status(broken), false)
  })

  it('rejects unsupported methods without starting a job', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const response = await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`, { method: 'DELETE' }))
    assert.equal(response.status, 405)
    const body = await response.json()
    assert.equal(body.ok, false)
  })

  it('reports the effective download source with the status', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const body = await (await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`))).json()
    assert.equal(body.config.pythonBaseUrl, DEFAULT_PYTHON_SOURCE)
    assert.equal(body.config.source, 'default')
    assert.equal(body.sources.default, DEFAULT_PYTHON_SOURCE)
    assert.equal(body.sources.official, OFFICIAL_PYTHON_SOURCE)
    // The guidance prompt names these paths, so they must come from the host,
    // not from the card guessing where a venv might live.
    assert.ok(body.paths.cacheDir.length > 0)
    assert.ok(body.paths.venv.length > 0)
  })

  it('saves a download source without starting a job', async () => {
    const root = isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const response = await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'config', config: { pythonBaseUrl: 'https://example.test/pbs', timeoutMs: 180000 } }),
    }))
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.ok, true)
    assert.equal(body.config.pythonBaseUrl, 'https://example.test/pbs')
    assert.equal(body.config.source, 'settings')
    assert.equal(readFileSync(join(root, 'home', 'ft-runtime.json'), 'utf8').includes('example.test'), true)
  })

  it('reports a rejected value instead of saving it', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const body = await (await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'config', config: { pythonBaseUrl: 'not-a-url' } }),
    }))).json()
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'INVALID_CONFIG')
  })

  it('answers a cancel with a state the card can render', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const response = await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'cancel' }),
    }))
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.ok, true)
    assert.ok(['missing', 'cancelled'].includes(body.status.phase))
  })

  it('refuses an unknown action without touching the runtime', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const response = await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'delete-everything' }),
    }))
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error.code, 'INVALID_ACTION')
  })
})
