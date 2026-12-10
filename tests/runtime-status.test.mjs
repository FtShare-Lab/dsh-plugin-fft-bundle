/**
 * Runtime details are observations, not constants. A fake venv and a persisted
 * backend status prove the card reads the installed interpreter, package
 * metadata, venv path and service locator rather than a hard-coded summary.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectRuntimeStatus } from '../lib/runtime.js'

function fakeEnvironment({ count = 7, talib = '9.9.9', version = '3.12.9' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-status-'))
  process.env.DSH_HOME = join(root, 'home')
  process.env.DSH_KLINE_CACHE_DIR = join(root, 'kline')
  delete process.env.DSH_KLINE_VENV
  delete process.env.DSH_KLINE_PYTHON
  const venv = join(root, 'kline', 'venv')
  const python = join(venv, 'bin', 'python')
  mkdirSync(join(venv, 'bin'), { recursive: true })
  writeFileSync(python, `#!/bin/sh\nprintf '%s\\n' '{"version":"${version}","count":${count},"talib":"${talib}"}'\n`)
  chmodSync(python, 0o755)
  const logs = join(root, 'kline', 'logs')
  mkdirSync(logs, { recursive: true })
  writeFileSync(join(logs, `backend-${process.pid}.json`), JSON.stringify({
    ok: true, phase: 'ready', message: '运行环境已就绪。', updated_at: Date.now(),
  }))
  const services = join(root, 'kline', 'runtime', 'services')
  mkdirSync(services, { recursive: true })
  writeFileSync(join(services, 'current.json'), JSON.stringify({ service_url: 'http://127.0.0.1:4321' }))
  return { root, venv, python }
}

describe('runtime status', () => {
  it('reads interpreter, venv, package and service details from the live files', async () => {
    const fake = fakeEnvironment()
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'ready')
    assert.equal(status.python.version, '3.12.9')
    assert.equal(status.python.path, fake.python)
    assert.equal(status.venv.path, fake.venv)
    assert.equal(status.deps.count, 7)
    assert.equal(status.deps.talib, '9.9.9')
    assert.equal(status.service.address, 'http://127.0.0.1:4321')
    assert.equal(status.service.status, 'running')
  })

  it('does not report a ready state when the venv is absent', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-empty-'))
    process.env.DSH_HOME = join(root, 'home')
    process.env.DSH_KLINE_CACHE_DIR = join(root, 'kline')
    delete process.env.DSH_KLINE_VENV
    delete process.env.DSH_KLINE_PYTHON
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'missing')
    assert.equal(status.python, undefined)
  })
})
