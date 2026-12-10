/**
 * The runtime route is the browser card's only link to the host. These tests
 * keep the read path offline: a missing environment must report `missing`, not
 * fail the route, and unsupported methods must be rejected without starting a
 * preparation job.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRuntimeRoute, RUNTIME_ROUTE } from '../lib/index.js'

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

  it('rejects unsupported methods without starting a job', async () => {
    isolated()
    const route = createRuntimeRoute({}, new URL('../lib/index.js', import.meta.url).href)
    const response = await route.fetch(new Request(`http://local${RUNTIME_ROUTE}`, { method: 'DELETE' }))
    assert.equal(response.status, 405)
    const body = await response.json()
    assert.equal(body.ok, false)
  })
})
