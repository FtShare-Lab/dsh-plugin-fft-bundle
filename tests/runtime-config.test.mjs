/**
 * The download configuration has one precedence order and one validator. These
 * tests keep the settings card honest: a saved value must beat the environment,
 * and a malformed value must be rejected instead of silently ignored.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_PYTHON_SOURCE,
  OFFICIAL_PYTHON_SOURCE,
  PYTHON_ASSETS,
  readRuntimeConfig,
  runtimeRequirements,
  writeRuntimeConfig,
} from '../lib/runtime.js'

function isolated() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-config-'))
  process.env.DSH_HOME = join(root, 'home')
  delete process.env.DSH_FT_PYTHON_BASE
  delete process.env.DSH_FT_PYTHON_TIMEOUT
  return root
}

describe('runtime configuration', () => {
  it('falls back to the domestic mirror and a ten-minute budget', () => {
    isolated()
    const config = readRuntimeConfig()
    assert.equal(config.pythonBaseUrl, DEFAULT_PYTHON_SOURCE)
    assert.equal(config.timeoutMs, 600_000)
    assert.equal(config.source, 'default')
  })

  it('lets the environment override the built-in default', () => {
    isolated()
    process.env.DSH_FT_PYTHON_BASE = 'https://example.test/pbs'
    process.env.DSH_FT_PYTHON_TIMEOUT = '120000'
    const config = readRuntimeConfig()
    assert.equal(config.pythonBaseUrl, 'https://example.test/pbs')
    assert.equal(config.timeoutMs, 120_000)
    assert.equal(config.source, 'environment')
  })

  it('lets a saved setting override the environment', () => {
    isolated()
    process.env.DSH_FT_PYTHON_BASE = 'https://example.test/from-env'
    writeRuntimeConfig({ pythonBaseUrl: OFFICIAL_PYTHON_SOURCE, timeoutMs: 240_000 })
    const config = readRuntimeConfig()
    assert.equal(config.pythonBaseUrl, OFFICIAL_PYTHON_SOURCE)
    assert.equal(config.timeoutMs, 240_000)
    assert.equal(config.source, 'settings')
  })

  it('writes only the fields it was given', () => {
    const root = isolated()
    writeRuntimeConfig({ pythonBaseUrl: 'https://example.test/only-base' })
    const stored = JSON.parse(readFileSync(join(root, 'home', 'ft-runtime.json'), 'utf8'))
    assert.deepEqual(stored, { pythonBaseUrl: 'https://example.test/only-base' })
  })

  it('rejects a source that is not http(s)', () => {
    isolated()
    assert.throws(() => writeRuntimeConfig({ pythonBaseUrl: 'ftp://example.test/pbs' }), /http/)
    assert.throws(() => writeRuntimeConfig({ pythonBaseUrl: '   ' }), /空/)
  })

  it('rejects a timeout outside the documented range', () => {
    isolated()
    assert.throws(() => writeRuntimeConfig({ timeoutMs: 1000 }), /超时/)
    assert.throws(() => writeRuntimeConfig({ timeoutMs: 60 * 60_000 }), /超时/)
  })

  it('ignores a settings file that is not valid JSON', () => {
    const root = isolated()
    mkdirSync(join(root, 'home'), { recursive: true })
    writeFileSync(join(root, 'home', 'ft-runtime.json'), '{ not json')
    const config = readRuntimeConfig()
    assert.equal(config.pythonBaseUrl, DEFAULT_PYTHON_SOURCE)
    assert.equal(config.source, 'default')
  })
})

describe('pinned python assets', () => {
  it('covers every supported platform with a sha256', () => {
    const keys = Object.keys(PYTHON_ASSETS)
    assert.deepEqual(keys.sort(), [
      'darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64',
    ])
    for (const [key, asset] of Object.entries(PYTHON_ASSETS)) {
      assert.match(asset.sha256, /^[a-f0-9]{64}$/, `${key} must pin a sha256`)
      assert.ok(asset.target.length > 0, `${key} must pin a target triple`)
    }
  })
})

describe('requirement preflight', () => {
  it('names the direct GitHub requirements no mirror can serve', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-req-'))
    process.env.DSH_KLINE_PACKAGE_ROOT = root
    try {
      writeFileSync(join(root, 'requirements.txt'), [
        'mcp==1.30.0',
        'ftshare @ https://github.com/FTShare-Lab/FTShare-python-sdk/archive/refs/tags/v1.0.7.tar.gz',
        '# a comment mentioning https://github.com/not-a-requirement',
        '',
      ].join('\n'))
      const { github } = runtimeRequirements('file:///tmp/index.js')
      assert.equal(github.length, 1)
      assert.match(github[0], /^ftshare @ https:\/\/github\.com\//)
    } finally {
      delete process.env.DSH_KLINE_PACKAGE_ROOT
    }
  })

  it('reports nothing when the chart package cannot be read', () => {
    process.env.DSH_KLINE_PACKAGE_ROOT = join(tmpdir(), 'dsh-runtime-req-missing')
    try {
      assert.deepEqual(runtimeRequirements('file:///tmp/index.js'), { github: [] })
    } finally {
      delete process.env.DSH_KLINE_PACKAGE_ROOT
    }
  })
})
