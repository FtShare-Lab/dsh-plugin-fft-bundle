/**
 * The downloader is the only part of the runtime that reaches the network, so it
 * is driven here against a local server: content that does not match the pinned
 * hash must fail loudly and leave no partial file behind, and an existing
 * partial file must be continued with a Range request instead of restarted.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  collectRuntimeStatus,
  downloadFile,
  PYTHON_ASSETS,
  PYTHON_PACKAGE,
  PYTHON_RELEASE,
  startRuntimeInstall,
} from '../lib/runtime.js'

const asset = PYTHON_ASSETS[`${process.platform}-${process.arch}`]
const assetFile = `cpython-${PYTHON_PACKAGE}+${PYTHON_RELEASE}-${asset?.target}-install_only_stripped.tar.gz`
const route = new URL('../lib/index.js', import.meta.url).href

async function serve(handler) {
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise(resolve => server.close(resolve)) }
}

function isolated(base) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-download-'))
  process.env.DSH_HOME = join(root, 'home')
  process.env.DSH_KLINE_CACHE_DIR = join(root, 'kline')
  process.env.DSH_FT_PYTHON_BASE = base
  process.env.DSH_FT_PYTHON_TIMEOUT = '60000'
  delete process.env.DSH_KLINE_PYTHON
  delete process.env.DSH_KLINE_VENV
  return root
}

function partialPath(root) {
  return join(root, 'home', 'runtimes', 'python', `${PYTHON_RELEASE}-${PYTHON_PACKAGE}-${asset.target}.part`)
}

async function waitFor(predicate, timeoutMs = 10_000) {
  const started = Date.now()
  for (;;) {
    const status = await collectRuntimeStatus()
    if (predicate(status)) return status
    if (Date.now() - started > timeoutMs) {
      throw new Error(`timed out at ${status.phase} ${status.errorCode ?? ''}`)
    }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

describe('runtime download', () => {
  it('rejects content that does not match the pinned hash and removes it', { skip: asset === undefined }, async () => {
    const requests = []
    const server = await serve((request, response) => {
      requests.push({ url: request.url, range: request.headers.range })
      response.writeHead(200, { 'content-length': '11' })
      response.end('hello world')
    })
    try {
      const root = isolated(server.origin)
      startRuntimeInstall({}, route)
      const status = await waitFor(value => value.phase === 'failed')
      assert.equal(status.errorCode, 'CHECKSUM_MISMATCH')
      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, `/${PYTHON_RELEASE}/${assetFile}`)
      assert.equal(requests[0].range, undefined)
      assert.equal(existsSync(partialPath(root)), false)
    } finally {
      await server.close()
    }
  })

  it('continues an existing partial file with a Range request', { skip: asset === undefined }, async () => {
    const ranges = []
    const server = await serve((request, response) => {
      ranges.push(request.headers.range)
      const rest = 'B'.repeat(5)
      response.writeHead(206, { 'content-length': String(rest.length), 'content-range': 'bytes 5-9/10' })
      response.end(rest)
    })
    try {
      const root = isolated(server.origin)
      mkdirSync(dirname(partialPath(root)), { recursive: true })
      writeFileSync(partialPath(root), 'AAAAA')
      startRuntimeInstall({}, route)
      const status = await waitFor(value => value.phase === 'failed')
      assert.equal(status.errorCode, 'CHECKSUM_MISMATCH')
      assert.deepEqual(ranges, ['bytes=5-'])
    } finally {
      await server.close()
    }
  })

  it('reports a refused download source without inventing a failure', { skip: asset === undefined }, async () => {
    const server = await serve((_request, response) => {
      response.writeHead(404)
      response.end()
    })
    try {
      isolated(server.origin)
      startRuntimeInstall({}, route)
      const status = await waitFor(value => value.phase === 'failed')
      assert.equal(status.errorCode, 'HTTP_404')
      assert.match(status.errorHint, /下载源|镜像/)
    } finally {
      await server.close()
    }
  })
})

describe('download completeness', () => {
  it('keeps a complete partial file when the server answers 416', async () => {
    const server = await serve((_request, response) => {
      response.writeHead(416, { 'content-range': 'bytes */5' })
      response.end()
    })
    try {
      const root = isolated(server.origin)
      const target = join(root, 'asset.part')
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, 'AAAAA')
      await downloadFile(`${server.origin}/asset`, target, { signal: new AbortController().signal })
      // A 416 means the range is already satisfied: the bytes on disk are the
      // download, and must not be truncated by an empty response body.
      assert.equal(readFileSync(target, 'utf8'), 'AAAAA')
    } finally {
      await server.close()
    }
  })
})
