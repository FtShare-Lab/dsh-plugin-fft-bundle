/**
 * Runtime status is an observation of the Python environment only. A fake venv
 * proves the card reads the installed interpreter, package metadata and venv
 * path rather than a hard-coded summary — and that green means the chart stack
 * can actually import. Backend processes and chart services are deliberately
 * outside this card's contract.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectRuntimeStatus, runtimePaths } from '../lib/runtime.js'

/**
 * Build a fake venv. The interpreter is a shell script: it answers the metadata
 * probe with JSON and exits 0 for the import probe, unless `<venv>/.import-fails`
 * exists — that is how one test makes the stack installable-looking but unloadable.
 */
function fakeEnvironment({
  version = '3.12.9',
  count = 7,
  talib = '9.9.9',
  venvVersion = '3.12.9',
  importFails = false,
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-status-'))
  process.env.DSH_HOME = join(root, 'home')
  process.env.DSH_KLINE_CACHE_DIR = join(root, 'kline')
  delete process.env.DSH_KLINE_VENV
  delete process.env.DSH_KLINE_PYTHON
  delete process.env.DSH_KLINE_RUNTIME_DIR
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
  const cacheDir = join(root, 'kline')
  const logs = join(cacheDir, 'logs')
  const services = join(cacheDir, 'runtime', 'services')
  mkdirSync(logs, { recursive: true })
  mkdirSync(services, { recursive: true })
  return { root, cacheDir, logs, services, venv, python }
}

describe('runtime status', () => {
  it('reads interpreter, venv and package details from the environment files', async () => {
    const fake = fakeEnvironment()
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'ready')
    assert.equal(status.python.version, '3.12.9')
    assert.equal(status.python.path, fake.python)
    assert.equal(status.venv.path, fake.venv)
    assert.equal(status.deps.count, 7)
    assert.equal(status.deps.talib, '9.9.9')
    assert.equal('service' in status, false)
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
    assert.equal(status.errorCode, undefined)
  })

  it('rejects an environment built on an interpreter below 3.11', async () => {
    fakeEnvironment({ venvVersion: '3.9.19', version: '3.9.19' })
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'PYTHON_VERSION')
    assert.match(status.errorHint, /3\.11|宿主/)
  })

  it('fails when the installed stack cannot be imported', async () => {
    fakeEnvironment({ importFails: true })
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'DEPS_BROKEN')
    assert.match(status.message, /talib/)
  })

  it('reports progress, not breakage, while the chart bootstrap owns the venv', async () => {
    const fake = fakeEnvironment({ importFails: true })
    writeFileSync(join(fake.venv, '.dsh-kline-bootstrap-running'), JSON.stringify({
      pid: process.pid, started_at: new Date().toISOString(),
    }))
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'installing')
    assert.equal(status.errorCode, undefined)
  })

  it('still reports a broken stack when the bootstrap marker is stale', async () => {
    const fake = fakeEnvironment({ importFails: true })
    writeFileSync(join(fake.venv, '.dsh-kline-bootstrap-running'), JSON.stringify({
      pid: process.pid, started_at: new Date(Date.now() - 11 * 60_000).toISOString(),
    }))
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'failed')
    assert.equal(status.errorCode, 'DEPS_BROKEN')
  })

  it('stays ready when the backend is absent, recovering or unreachable', async () => {
    const fake = fakeEnvironment()
    writeFileSync(join(fake.logs, 'backend-999999.json'), JSON.stringify({
      ok: false, phase: 'recovering', error: 'backend_exited', message: '运行环境校验或准备失败。',
      host_process_id: process.pid, updated_at: Date.now(),
    }))
    writeFileSync(join(fake.services, 'current.json'), JSON.stringify({ service_url: 'http://127.0.0.1:1' }))
    const status = await collectRuntimeStatus()
    assert.equal(status.phase, 'ready')
    assert.equal(status.message, '运行环境已就绪。')
    assert.equal('service' in status, false)
  })

  it('gives the Agent diagnosis entry the host-confirmed status and log paths', () => {
    const fake = fakeEnvironment()
    const paths = runtimePaths(new URL('../lib/index.js', import.meta.url).href)
    assert.equal(paths.cacheDir, fake.cacheDir)
    assert.equal(paths.venv, fake.venv)
    assert.equal(paths.hostPid, String(process.env.DSH_KLINE_HOST_PID || process.pid))
    assert.equal(paths.logsDir, fake.logs)
    assert.equal(paths.runtimeDir, join(fake.cacheDir, 'runtime'))
    assert.equal(paths.servicesDir, fake.services)
    assert.equal(paths.backendStatusPath, join(fake.logs, `backend-${paths.hostPid}.json`))
    assert.equal(paths.backendLogPath, join(fake.logs, `backend-${paths.hostPid}.log`))
    assert.equal(paths.bootstrapLog, join(fake.cacheDir, 'bootstrap.log'))
    assert.equal('chartPort' in paths, false)
  })

  it('resolves the runtime directory from DSH_KLINE_RUNTIME_DIR like the chart service', () => {
    const fake = fakeEnvironment()
    const custom = join(fake.root, 'custom-runtime')
    process.env.DSH_KLINE_RUNTIME_DIR = `  ${custom}  `
    try {
      const paths = runtimePaths(new URL('../lib/index.js', import.meta.url).href)
      assert.equal(paths.runtimeDir, custom)
      assert.equal(paths.servicesDir, join(custom, 'services'))
      assert.equal(paths.logsDir, fake.logs)
      assert.equal(paths.backendStatusPath, join(fake.logs, `backend-${paths.hostPid}.json`))
    } finally {
      delete process.env.DSH_KLINE_RUNTIME_DIR
    }
  })
})
