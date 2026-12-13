/**
 * Runtime details are observations, not constants. A fake venv and a persisted
 * backend status prove the card reads the installed interpreter, package
 * metadata, venv path and service locator rather than a hard-coded summary —
 * and that a green card means the stack can actually import, not merely that
 * packages were installed.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectRuntimeStatus } from '../lib/runtime.js'

/**
 * Build a fake venv plus the files the chart writes.
 *
 * The interpreter is a shell script: it answers the metadata probe with JSON and
 * exits 0 for the import probe, unless `<venv>/.import-fails` exists — that is
 * how one test makes the stack installable-looking but unloadable.
 */
function fakeEnvironment({
  version = '3.12.9',
  count = 7,
  talib = '9.9.9',
  venvVersion = '3.12.9',
  backendOk = true,
  backendPid = process.pid,
  serviceUrl = 'live',
  importFails = false,
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-status-'))
  process.env.DSH_HOME = join(root, 'home')
  process.env.DSH_KLINE_CACHE_DIR = join(root, 'kline')
  delete process.env.DSH_KLINE_VENV
  delete process.env.DSH_KLINE_PYTHON
  const venv = join(root, 'kline', 'venv')
  const python = join(venv, 'bin', 'python')
  mkdirSync(join(venv, 'bin'), { recursive: true })
  mkdirSync(join(venv, 'lib'), { recursive: true })
  writeFileSync(join(venv, 'pyvenv.cfg'), `home = /private/python\nversion = ${venvVersion}\n`)
  writeFileSync(python, `#!/bin/sh
case "$*" in
  *importlib.import_module*)
    if [ -f "${venv}/.import-fails" ]; then
      echo "talib: dlopen(...): code signature invalid"
      exit 1
    fi
    exit 0
    ;;
esac
printf '%s\\n' '{"version":"${version}","count":${count},"talib":"${talib}"}'
`)
  chmodSync(python, 0o755)
  if (importFails) writeFileSync(join(venv, '.import-fails'), '')
  const logs = join(root, 'kline', 'logs')
  mkdirSync(logs, { recursive: true })
  writeFileSync(join(logs, `backend-${backendPid}.json`), JSON.stringify({
    ok: backendOk, phase: backendOk ? 'ready' : 'recovering', message: '运行环境已就绪。',
    host_process_id: backendPid, updated_at: Date.now(),
  }))
  const services = join(root, 'kline', 'runtime', 'services')
  mkdirSync(services, { recursive: true })
  return { root, venv, python, services, serviceUrl }
}

/** A locator pointing at a real listener, so the liveness probe can succeed. */
async function liveService() {
  const server = createServer((_request, response) => { response.writeHead(200); response.end('ok') })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) }
}

function writeLocator(services, url) {
  writeFileSync(join(services, 'current.json'), JSON.stringify({ service_url: url }))
}

describe('runtime status', () => {
  it('reads interpreter, venv, package and service details from the live files', async () => {
    const fake = fakeEnvironment()
    const service = await liveService()
    try {
      writeLocator(fake.services, service.url)
      const status = await collectRuntimeStatus()
      assert.equal(status.phase, 'ready')
      assert.equal(status.python.version, '3.12.9')
      assert.equal(status.python.path, fake.python)
      assert.equal(status.venv.path, fake.venv)
      assert.equal(status.deps.count, 7)
      assert.equal(status.deps.talib, '9.9.9')
      assert.equal(status.service.address, service.url)
      assert.equal(status.service.status, 'running')
    } finally {
      await service.close()
    }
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

  it('rejects an environment built on an interpreter below 3.11', async () => {
    const fake = fakeEnvironment({ venvVersion: '3.9.19', version: '3.9.19' })
    writeLocator(fake.services, 'http://127.0.0.1:1')
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'PYTHON_VERSION')
    assert.match(status.errorHint, /3\.11|宿主/)
  })

  it('fails when the installed stack cannot be imported', async () => {
    const fake = fakeEnvironment({ importFails: true })
    writeLocator(fake.services, 'http://127.0.0.1:1')
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'DEPS_BROKEN')
    assert.match(status.message, /talib/)
  })

  it('reports progress, not breakage, while the chart bootstrap owns the venv', async () => {
    const fake = fakeEnvironment({ importFails: true })
    writeLocator(fake.services, 'http://127.0.0.1:1')
    writeFileSync(join(fake.venv, '.dsh-kline-bootstrap-running'), JSON.stringify({
      pid: process.pid, started_at: new Date().toISOString(),
    }))
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'installing')
    assert.equal(status.errorCode, undefined)
  })

  it('still reports a broken stack when the bootstrap marker is stale', async () => {
    const fake = fakeEnvironment({ importFails: true })
    writeLocator(fake.services, 'http://127.0.0.1:1')
    writeFileSync(join(fake.venv, '.dsh-kline-bootstrap-running'), JSON.stringify({
      pid: process.pid, started_at: new Date(Date.now() - 11 * 60_000).toISOString(),
    }))
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'DEPS_BROKEN')
  })

  it('ignores a backend status written by another host process', async () => {
    const fake = fakeEnvironment({ backendPid: process.pid + 1 })
    writeLocator(fake.services, 'http://127.0.0.1:1')
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'starting')
    assert.notEqual(status.phase, 'ready')
  })

  it('refuses to call the runtime ready when the service does not answer', async () => {
    const fake = fakeEnvironment()
    writeLocator(fake.services, 'http://127.0.0.1:1')
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'SERVICE_UNREACHABLE')
    assert.match(status.errorHint, /重开 DSH/)
  })
})
