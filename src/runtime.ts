/**
 * Runtime environment status and preparation for the interactive chart stack.
 *
 * The browser card never downloads, unpacks, or runs pip. This host module owns
 * one job at a time, writes stage events through the host logger so the existing
 * FT log export captures them, and prepares the same default venv the chart
 * launcher already looks for. It resolves exactly one thing itself — a private
 * CPython — and leaves every dependency decision to the chart package's own
 * `--bootstrap-runtime` mode.
 *
 * A private interpreter is required on macOS: the host's bundled Python carries
 * a hardened runtime, so any third-party native extension (TA-Lib, the Rust core
 * of pydantic) is rejected for a mismatched signing team. Windows uses the
 * bundled interpreter the chart launcher already prefers.
 *
 * @module @dsh-ft/finance-all-in-one/runtime
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

/** Exact Fetch route the browser card reads and controls. */
export const RUNTIME_ROUTE = '/api/ft-runtime'

/** CPython series this bundle provisions. */
const PYTHON_SERIES = '3.12'
/** Pinned python-build-standalone release; exported so tooling can name the asset. */
export const PYTHON_RELEASE = '20261210'
/** Pinned CPython package inside that release. */
export const PYTHON_PACKAGE = '3.12.16'
const TOTAL_STEPS = 3

/** Download source used unless settings or the environment name another. */
export const DEFAULT_PYTHON_SOURCE = 'https://registry.npmmirror.com/-/binary/python-build-standalone'
/** Astral's own mirror of the same release assets. */
export const OFFICIAL_PYTHON_SOURCE = 'https://releases.astral.sh/github/python-build-standalone/releases/download'

const DEFAULT_TIMEOUT_MS = 10 * 60_000
const MIN_TIMEOUT_MS = 30_000
const MAX_TIMEOUT_MS = 30 * 60_000
/** Per-attempt connect and inter-chunk deadlines; a hang fails instead of spinning. */
const CONNECT_TIMEOUT_MS = 15_000
const IDLE_TIMEOUT_MS = 20_000
/** One download plus two resumed retries for transport-class failures only. */
const DOWNLOAD_ATTEMPTS = 3

/**
 * Pinned release assets. A hash here is the only trust anchor for a downloaded
 * archive, so all three fields move together when the pin is bumped.
 */
export const PYTHON_ASSETS: Readonly<Record<string, { readonly target: string; readonly sha256: string }>> = {
  'darwin-arm64': { target: 'aarch64-apple-darwin', sha256: '5cf66ad0310b94fa116a65da2074c859d5160f3b144c71cc8aa9beb2b4a995e3' },
  'darwin-x64': { target: 'x86_64-apple-darwin', sha256: 'be3d08cf51dbb03e428e7a15109b880228d7260d613a4b1c831fae54e12db191' },
  'linux-x64': { target: 'x86_64-unknown-linux-gnu', sha256: '05c0406598a6c779949accd76e08e45a324791d461a3770c6966c07030b5718d' },
  'linux-arm64': { target: 'aarch64-unknown-linux-gnu', sha256: '7a359eb34907c3423a78367f0dd7f5f50c5ecc6d854a29647afc227ef50dd02c' },
  'win32-x64': { target: 'x86_64-pc-windows-msvc', sha256: '5039be67784d9dbe0f4b91bca9a7031d1b0ad3b79cf36ce5798553fbdc3b41bb' },
  'win32-arm64': { target: 'aarch64-pc-windows-msvc', sha256: '11508ee8375b8b8381a1fe148b4ee5d07d747c41ea0de78df561ef0cdc502ed0' },
}

type RuntimePhase = 'missing' | 'installing' | 'starting' | 'ready' | 'failed' | 'cancelled'

/** One read of the runtime card's state. */
export interface RuntimeStatus {
  phase: RuntimePhase
  step: number
  totalSteps: number
  message: string
  runId?: string
  errorCode?: string
  /** One actionable line shown under the error code, never a stack trace. */
  errorHint?: string
  updatedAt: string
  python?: { version: string; path: string }
  venv?: { path: string }
  deps?: { count?: number; talib?: string }
  service?: { status: string; address?: string; checkedAt?: string }
  /** Short current sub-operation shown under the single status line. */
  detail?: string
  /** Optional 0..1 progress when the current download reports a total. */
  progress?: number
  /** Bytes received for the current download, when one is running. */
  received?: number
  /** Total bytes for the current download, when the server reports it. */
  total?: number
  /** Instantaneous transfer rate in bytes per second. */
  rate?: number
}

/** One resolved configuration: what is used, and where the value came from. */
export interface RuntimeConfigView {
  pythonBaseUrl: string
  timeoutMs: number
  source: 'settings' | 'environment' | 'default'
}

/** Host logger surface; cordis supplies the named logger. */
interface LoggerLike {
  info(message: string, fields?: Record<string, unknown>): void
  warn(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
}

/** Host context slice this module reads. */
export interface RuntimeContext {
  logger?: (() => LoggerLike) | LoggerLike
}

interface CommandResult { code: number; stdout: string; stderr: string }

interface RuntimeJob {
  readonly runId: string
  readonly controller: AbortController
  child?: ChildProcess
}

/** A failure that maps to exactly one code and one next step on the card. */
export class RuntimeFailure extends Error {
  constructor(readonly code: string, message: string, readonly hint?: string) {
    super(message)
    this.name = 'RuntimeFailure'
  }
}

let current: RuntimeStatus | undefined
let job: RuntimeJob | undefined
let probeCache: { key: string; at: number; value: RuntimeStatus } | undefined

/** Read `$DSH_HOME`, falling back to the host default. */
function dshHome(): string {
  return resolve(process.env.DSH_HOME || join(homedir(), '.dsh'))
}

/** Private runtime root; nothing here lives in a cache the user clears casually. */
function runtimeRoot(): string {
  return join(dshHome(), 'runtimes')
}

function installDirectory(): string {
  return join(runtimeRoot(), 'python', `${PYTHON_RELEASE}-${PYTHON_PACKAGE}`)
}

function markerPath(): string {
  return join(installDirectory(), 'install.json')
}

function configPath(): string {
  return join(dshHome(), 'ft-runtime.json')
}

/** Default cache directory the chart launcher reads; mirrors its rules. */
function klineStateDirectory(): string {
  const explicit = String(process.env.DSH_KLINE_CACHE_DIR ?? '').trim()
  if (explicit !== '') return resolve(explicit)
  if (process.platform === 'win32') {
    return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'dsh_kline')
  }
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'dsh_kline')
}

function klineVenvDirectory(): string {
  const explicit = String(process.env.DSH_KLINE_VENV ?? '').trim()
  return explicit !== '' ? resolve(explicit) : join(klineStateDirectory(), 'venv')
}

function venvPython(venv: string): string {
  return process.platform === 'win32'
    ? join(venv, 'Scripts', 'python.exe')
    : join(venv, 'bin', 'python')
}

/** Split a JSON line, returning undefined for non-JSON noise. */
function parseJson<T>(text: string): T | undefined {
  try { return JSON.parse(text) as T } catch { return undefined }
}

/** Reduce a noisy child chunk to one readable status detail. */
function lastLine(chunk: string): string | undefined {
  const line = chunk.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).map(value => value.trim()).filter(Boolean).at(-1)
  return line === undefined ? undefined : line.slice(0, 160)
}

/** Accept an http(s) source URL; anything else is a configuration error. */
function normalizeSource(raw: unknown): string {
  const text = String(raw ?? '').trim()
  if (text === '') throw new RuntimeFailure('INVALID_CONFIG', '下载源不能为空。', '填一个 http(s) 地址，例如默认镜像。')
  if (!/^https?:\/\//i.test(text)) {
    throw new RuntimeFailure('INVALID_CONFIG', '下载源必须是 http(s) 地址。', '例如 https://registry.npmmirror.com/-/binary/python-build-standalone')
  }
  return text.replace(/\/+$/, '')
}

/** Accept a millisecond budget inside the documented bounds. */
function normalizeTimeout(raw: unknown): number {
  const value = Number(raw)
  if (!Number.isFinite(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    throw new RuntimeFailure('INVALID_CONFIG', `超时必须在 ${MIN_TIMEOUT_MS / 1000}–${MAX_TIMEOUT_MS / 60000} 分钟之间。`)
  }
  return Math.round(value)
}

/** Read the stored settings file; a malformed file contributes nothing. */
function storedSettings(): Record<string, unknown> {
  try {
    return parseJson<Record<string, unknown>>(readFileSync(configPath(), 'utf8')) ?? {}
  } catch { return {} }
}

/**
 * Resolve the effective configuration.
 *
 * A value saved from the settings card wins over the environment, which wins
 * over the built-in default: the card is the user's explicit choice, and the
 * variables are the escape hatch for an agent that cannot click.
 * @param env - the environment to read; defaults to this process.
 * @returns the effective values and which layer supplied them.
 */
export function readRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfigView {
  const stored = storedSettings()
  const envBase = String(env.DSH_FT_PYTHON_BASE ?? '').trim()
  const envTimeout = String(env.DSH_FT_PYTHON_TIMEOUT ?? '').trim()
  const storedBase = typeof stored.pythonBaseUrl === 'string' ? stored.pythonBaseUrl : undefined
  const storedTimeout = stored.timeoutMs === undefined ? undefined : stored.timeoutMs
  const source = storedBase !== undefined || storedTimeout !== undefined
    ? 'settings'
    : envBase !== '' || envTimeout !== '' ? 'environment' : 'default'
  return {
    pythonBaseUrl: normalizeSource(storedBase ?? (envBase !== '' ? envBase : DEFAULT_PYTHON_SOURCE)),
    timeoutMs: normalizeTimeout(storedTimeout ?? (envTimeout !== '' ? envTimeout : DEFAULT_TIMEOUT_MS)),
    source,
  }
}

/**
 * Persist a settings patch and return the effective configuration.
 *
 * Only fields the caller names are written, so a future field keeps its
 * default instead of being frozen at today's value.
 * @param patch - candidate values from the settings card.
 * @returns the configuration that now applies.
 */
export function writeRuntimeConfig(patch: { pythonBaseUrl?: unknown; timeoutMs?: unknown }): RuntimeConfigView {
  const next: Record<string, unknown> = { ...storedSettings() }
  if (patch.pythonBaseUrl !== undefined) next.pythonBaseUrl = normalizeSource(patch.pythonBaseUrl)
  if (patch.timeoutMs !== undefined) next.timeoutMs = normalizeTimeout(patch.timeoutMs)
  mkdirSync(dirname(configPath()), { recursive: true })
  writeFileSync(configPath(), `${JSON.stringify(next, null, 2)}\n`)
  return readRuntimeConfig()
}

/** Target triple and pinned hash for this platform. */
function assetFor(platform = process.platform, arch = process.arch): { target: string; sha256: string } {
  const asset = PYTHON_ASSETS[`${platform}-${arch}`]
  if (asset === undefined) {
    throw new RuntimeFailure(
      'UNSUPPORTED_PLATFORM',
      `不支持的平台：${platform}-${arch}。`,
      '可以自己准备 Python 3.11+，再用 DSH_KLINE_PYTHON 指向它。',
    )
  }
  return asset
}

/** Release asset file name for one target. */
function assetName(target: string): string {
  return `cpython-${PYTHON_PACKAGE}+${PYTHON_RELEASE}-${target}-install_only_stripped.tar.gz`
}

/** Run one child process, capture bounded output, and never use a shell. */
function run(command: string, args: readonly string[], options: {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  onStdout?: (chunk: string) => void
  onStderr?: (chunk: string) => void
} = {}): Promise<CommandResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    if (job !== undefined) job.child = child
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      reject(new Error(`${command} timed out after ${options.timeoutMs ?? 120_000}ms`))
    }, options.timeoutMs ?? 120_000)
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stdout = (stdout + text).slice(-16_384)
      options.onStdout?.(text)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderr = (stderr + text).slice(-16_384)
      options.onStderr?.(text)
    })
    child.once('error', error => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (job !== undefined && job.child === child) job.child = undefined
      resolvePromise({ code: code ?? 1, stdout, stderr })
    })
  })
}

const PROXY_NAMES = ['https_proxy', 'http_proxy', 'all_proxy', 'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY'] as const

/** Whether this process is already routed through a proxy. */
function proxyActive(env: NodeJS.ProcessEnv = process.env): boolean {
  return PROXY_NAMES.some(name => String(env[name] ?? '').trim() !== '')
}

/**
 * Proxy names written to `$DSH_HOME/.env`.
 *
 * The harness installs the proxy dispatcher once, at launch, from its own
 * environment snapshot; editing the file while it runs changes nothing. A hint
 * that ignores that sends the user in a circle, so the failure text has to know
 * whether the file already asks for a proxy.
 */
function proxyConfiguredInHome(): boolean {
  let text: string
  try {
    text = readFileSync(join(dshHome(), '.env'), 'utf8')
  } catch {
    return false
  }
  return text.split(/\r?\n/).some(line => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)
    return match !== null && PROXY_NAMES.includes(match[1] as typeof PROXY_NAMES[number])
  })
}

/** One truthful next step for a network failure, given the proxy state. */
function proxyAdvice(): string {
  if (proxyActive()) {
    return '当前进程已启用代理（来自启动时的环境变量）：确认代理本身可用，或换一个下载源。'
  }
  if (proxyConfiguredInHome()) {
    return '代理已写在 ~/.dsh/.env，但只在 DSH 启动时生效：重启 DSH 后再试，运行中改这个文件不会生效。'
  }
  return '如使用代理：把 HTTPS_PROXY 写进 ~/.dsh/.env 并重启 DSH（只在启动时读取）；否则换一个下载源。'
}

/** Map one transport error to a card code without guessing at the cause. */
function classifyNetworkError(error: unknown, timedOut: 'connect' | 'idle' | undefined): RuntimeFailure {
  if (timedOut !== undefined) {
    return new RuntimeFailure(
      'NET_TIMEOUT',
      timedOut === 'connect' ? '连接下载源超时。' : '下载中断：超过 20 秒没有收到数据。',
      proxyAdvice(),
    )
  }
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause
  const code = cause?.code ?? ''
  const text = `${code} ${error instanceof Error ? error.message : String(error)}`
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(text)) {
    return new RuntimeFailure('NET_DNS', '无法解析下载源域名。', proxyAdvice())
  }
  if (/CERT|SSL|TLS|UNABLE_TO_VERIFY|self.signed|EPROTO/i.test(text)) {
    return new RuntimeFailure(
      'NET_TLS',
      '与下载源建立加密连接失败。',
      `公司代理需要它的 CA：设置 NODE_EXTRA_CA_CERTS 后重启 DSH。${proxyAdvice()}`,
    )
  }
  return new RuntimeFailure('NET_FAILED', '下载连接失败。', proxyAdvice())
}

/** Bytes on disk, or 0 when the file does not exist yet. */
async function partialSize(path: string): Promise<number> {
  try { return (await stat(path)).size } catch { return 0 }
}

/** Human-readable byte count for the card's detail line. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * Download one file into `destination`, resuming a partial file when possible.
 *
 * Only transport failures retry, and each retry keeps the bytes already on
 * disk. A timeout, DNS, TLS, or 4xx answer is not something a second attempt
 * fixes, so it fails immediately and lets the card say why. Nothing here
 * switches sources: that is the user's decision, made in settings.
 * Exported so the download contract (resume, completeness, cancellation) can
 * be exercised without a real release asset.
 * @param url - absolute asset URL.
 * @param destination - file to create or extend.
 * @param options - cancellation, deadlines, and progress reporting.
 */
export async function downloadFile(url: string, destination: string, options: {
  signal: AbortSignal
  onProgress?: (received: number, total: number | undefined, rate: number | undefined) => void
}): Promise<void> {
  mkdirSync(dirname(destination), { recursive: true })
  let attempt = 0
  for (;;) {
    attempt += 1
    const existing = await partialSize(destination)
    const controller = new AbortController()
    let timedOut: 'connect' | 'idle' | undefined
    const cancel = (): void => controller.abort()
    options.signal.addEventListener('abort', cancel, { once: true })
    let connectTimer: NodeJS.Timeout | undefined = setTimeout(() => {
      timedOut = 'connect'
      controller.abort()
    }, CONNECT_TIMEOUT_MS)
    const startedAt = Date.now()
    try {
      const headers: Record<string, string> = { 'user-agent': 'dsh-ft-runtime' }
      if (existing > 0) headers.range = `bytes=${existing}-`
      const response = await fetch(url, { redirect: 'follow', headers, signal: controller.signal })
      clearTimeout(connectTimer)
      connectTimer = undefined
      if (response.status === 416) {
        // The server refuses this range because the file already covers it:
        // keep the bytes on disk. Opening it for writing here would truncate a
        // complete download and cost the whole transfer again.
        return
      }
      if (!response.ok) {
        if (response.status === 404) {
          throw new RuntimeFailure(
            'HTTP_404',
            '下载源没有这个文件。',
            '该地址可能不是完整的 python-build-standalone 镜像，换官方源或自定义地址再试。',
          )
        }
        throw new RuntimeFailure(
          `HTTP_${response.status}`,
          `下载源返回 ${response.status}。`,
          '确认下载源地址正确后重试。',
        )
      }
      const resumable = response.status === 206 && existing > 0
      const declared = Number(response.headers.get('content-length'))
      const total = Number.isFinite(declared) && declared > 0
        ? declared + (resumable ? existing : 0)
        : undefined
      let received = resumable ? existing : 0
      const stream = createWriteStream(destination, { flags: resumable ? 'a' : 'w' })
      const streamError = new Promise<never>((_, reject) => { stream.once('error', reject) })
      let idleTimer: NodeJS.Timeout | undefined = setTimeout(() => {
        timedOut = 'idle'
        controller.abort()
      }, IDLE_TIMEOUT_MS)
      const resetIdle = (): void => {
        if (idleTimer !== undefined) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => {
          timedOut = 'idle'
          controller.abort()
        }, IDLE_TIMEOUT_MS)
      }
      try {
        if (response.body === null) throw new RuntimeFailure('NET_FAILED', '下载源返回了空响应。')
        for await (const chunk of response.body) {
          resetIdle()
          const bytes = Buffer.from(chunk as Uint8Array)
          received += bytes.length
          if (!stream.write(bytes)) await Promise.race([once(stream, 'drain'), streamError])
          const elapsed = (Date.now() - startedAt) / 1000
          const rate = elapsed > 0.2 ? Math.round((received - (resumable ? existing : 0)) / elapsed) : undefined
          options.onProgress?.(received, total, rate)
        }
        await Promise.race([
          new Promise<void>((resolveEnd, rejectEnd) => { stream.end((error?: Error | null) => error ? rejectEnd(error) : resolveEnd()) }),
          streamError,
        ])
      } finally {
        if (idleTimer !== undefined) clearTimeout(idleTimer)
        if (!stream.closed) stream.destroy()
      }
      return
    } catch (error) {
      if (options.signal.aborted) throw new RuntimeFailure('CANCELLED', '已取消。')
      const failure = error instanceof RuntimeFailure ? error : classifyNetworkError(error, timedOut)
      const retryable = failure.code === 'NET_FAILED' || failure.code.startsWith('HTTP_5')
      if (!retryable || attempt >= DOWNLOAD_ATTEMPTS) throw failure
      await new Promise(done => setTimeout(done, 800 * attempt))
    } finally {
      if (connectTimer !== undefined) clearTimeout(connectTimer)
      options.signal.removeEventListener('abort', cancel)
    }
  }
}

/** Stream the file through SHA-256 and compare it with the pin. */
async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Read and validate the install marker. */
function installedPython(): string | undefined {
  let text: string
  try {
    text = readFileSync(markerPath(), 'utf8')
  } catch {
    return undefined
  }
  const marker = parseJson<{ sha256?: string; target?: string }>(text)
  if (marker === undefined) return undefined
  const expected = assetFor()
  if (marker.target !== expected.target || marker.sha256 !== expected.sha256) return undefined
  const python = process.platform === 'win32'
    ? join(installDirectory(), 'python', 'python.exe')
    : join(installDirectory(), 'python', 'bin', 'python3')
  return existsSync(python) ? python : undefined
}

/** Interpreter a Windows desktop install ships; the chart launcher prefers it. */
function bundledWindowsPython(): string | undefined {
  if (process.platform !== 'win32') return undefined
  const root = join(dirname(process.execPath), 'resources', 'runtime', 'primary-runtime', 'dependencies', 'python')
  for (const candidate of [join(root, 'python.exe'), join(root, 'bin', 'python.exe')]) {
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

/** Download, verify, unpack, and install the pinned CPython once. */
async function installPython(status: (patch: Partial<RuntimeStatus>) => void, logger?: LoggerLike): Promise<string> {
  const asset = assetFor()
  const name = assetName(asset.target)
  const source = readRuntimeConfig()
  const url = `${source.pythonBaseUrl}/${PYTHON_RELEASE}/${name}`
  const partial = join(runtimeRoot(), 'python', `${PYTHON_RELEASE}-${PYTHON_PACKAGE}-${asset.target}.part`)

  logger?.info('runtime.python.download.start', { url, source: source.source, resumed: existsSync(partial) })
  await downloadFile(url, partial, {
    signal: jobController(),
    onProgress: (received, total, rate) => {
      status({
        message: '正在下载 Python 运行环境。',
        received,
        ...(total === undefined ? {} : { total, progress: Math.min(1, received / total) }),
        ...(rate === undefined ? {} : { rate }),
        detail: total === undefined
          ? `已下载 ${formatBytes(received)}`
          : `${formatBytes(received)} / ${formatBytes(total)}`,
      })
    },
  })
  logger?.info('runtime.python.download.result', { bytes: await partialSize(partial) })

  status({ message: '正在校验下载内容。', detail: name, progress: undefined, received: undefined, total: undefined })
  const actual = await sha256OfFile(partial)
  if (actual !== asset.sha256) {
    await rm(partial, { force: true })
    throw new RuntimeFailure(
      'CHECKSUM_MISMATCH',
      '下载内容与固定校验值不一致，已删除。',
      '下载源可能返回了别的内容，换官方源或自定义地址再试。',
    )
  }

  logger?.info('runtime.python.install.start', { target: asset.target, sha256: asset.sha256 })
  status({ message: '正在安装 Python 运行环境。', detail: '正在解包…' })
  const parent = join(runtimeRoot(), 'python')
  mkdirSync(parent, { recursive: true })
  const staging = await mkdtemp(join(parent, '.stage-'))
  try {
    const tar = await run('tar', ['-xzf', partial, '-C', staging], { timeoutMs: 120_000 })
    if (tar.code !== 0) {
      throw new RuntimeFailure('EXTRACT_FAILED', '解包失败。', `归档可能已损坏，删除 ${partial} 后重试。`)
    }
    const extracted = join(staging, 'python')
    const python = process.platform === 'win32'
      ? join(extracted, 'python.exe')
      : join(extracted, 'bin', 'python3')
    if (!existsSync(python)) {
      throw new RuntimeFailure('EXTRACT_FAILED', '解包结果里没有 Python 可执行文件。', '平台或架构可能不匹配。')
    }
    const probe = await run(python, ['-V'], { timeoutMs: 30_000 })
    const reported = `${probe.stdout}${probe.stderr}`.trim()
    if (probe.code !== 0 || !reported.includes(PYTHON_SERIES)) {
      throw new RuntimeFailure(
        'PYTHON_BROKEN',
        `解出的解释器不可用：${reported || `退出码 ${probe.code}`}`,
        '当前平台的安装包可能不完整，重试或换一个下载源。',
      )
    }
    await rm(installDirectory(), { recursive: true, force: true })
    mkdirSync(installDirectory(), { recursive: true })
    // The archive's root is one `python/` directory; keep that name so the
    // marker and the interpreter path below agree on one layout.
    await rename(extracted, join(installDirectory(), 'python'))
    writeFileSync(markerPath(), `${JSON.stringify({
      release: PYTHON_RELEASE,
      package: PYTHON_PACKAGE,
      target: asset.target,
      sha256: asset.sha256,
      installedAt: new Date().toISOString(),
    }, null, 2)}\n`)
    await rm(partial, { force: true }).catch(() => {})
    const installed = process.platform === 'win32'
      ? join(installDirectory(), 'python', 'python.exe')
      : join(installDirectory(), 'python', 'bin', 'python3')
    logger?.info('runtime.python.install.result', { python: installed })
    return installed
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

/** The running job's cancellation signal, or a never-aborted one outside a job. */
function jobController(): AbortSignal {
  return job?.controller.signal ?? new AbortController().signal
}

/** Locate the chart package from this bundle's own resolution path. */
function klineRoot(baseUrl: string): string {
  const override = String(process.env.DSH_KLINE_PACKAGE_ROOT ?? '').trim()
  if (override !== '') return resolve(override)
  const require = createRequire(baseUrl)
  return dirname(require.resolve('@ftshare-lab/dsh-kline/package.json'))
}

/** Prepare the chart's own venv through its launcher, not a copied requirements list. */
async function bootstrapKline(
  baseUrl: string,
  python: string,
  runId: string,
  logger?: LoggerLike,
  onData?: (chunk: string) => void,
): Promise<void> {
  const root = klineRoot(baseUrl)
  const launcher = join(root, 'scripts', 'run-dsh-kline.mjs')
  if (!existsSync(launcher)) throw new RuntimeFailure('KLINE_PACKAGE_MISSING', `找不到图表启动器：${launcher}`)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DSH_KLINE_PYTHON: python,
    DSH_KLINE_RUNTIME_MODE: 'auto',
    DSH_KLINE_DEFER_BOOTSTRAP: '0',
  }
  delete env.DSH_KLINE_VENV
  const result = await new Promise<CommandResult & { killed?: boolean }>((resolvePromise, reject) => {
    const child = spawn(process.execPath, [launcher, '--bootstrap-runtime'], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    if (job !== undefined) job.child = child
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new RuntimeFailure('DEPS_TIMEOUT', '依赖安装超时。'))
    }, readRuntimeConfig().timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stdout = (stdout + text).slice(-16_384)
      onData?.(text)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderr = (stderr + text).slice(-16_384)
      onData?.(text)
    })
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => {
      clearTimeout(timer)
      if (job !== undefined && job.child === child) job.child = undefined
      resolvePromise({ code: code ?? 1, stdout, stderr })
    })
  })
  if (result.code !== 0) {
    const tail = result.stderr.trim().split(/\r?\n/).slice(-8).join('\n')
    logger?.error('runtime.deps.install.failed', { runId, exitCode: result.code, tail })
    throw new RuntimeFailure(
      'DEPS_FAILED',
      `依赖安装失败：${tail || `退出码 ${result.code}`}`,
    )
  }
  logger?.info('runtime.deps.install.result', { runId, venv: klineVenvDirectory() })
}

/** Read the latest backend status the chart shim persists for this host. */
function readBackendStatus(): { ok?: boolean; phase?: string; error?: string; message?: string; updatedAt?: string } | undefined {
  const directory = join(klineStateDirectory(), 'logs')
  if (!existsSync(directory)) return undefined
  const hostPid = String(process.env.DSH_KLINE_HOST_PID || process.pid)
  const preferred = `backend-${hostPid}.json`
  let selected: { at: number; value: Record<string, unknown> } | undefined
  for (const name of readdirSync(directory)) {
    if (!name.startsWith('backend-') || !name.endsWith('.json')) continue
    if (name !== preferred && existsSync(join(directory, preferred))) continue
    const path = join(directory, name)
    try {
      const value = parseJson<Record<string, unknown>>(readFileSync(path, 'utf8'))
      if (value === undefined) continue
      // A file written by another host process is the previous session: this
      // process cannot reach that service, so its `ok` must not turn the card
      // green after a restart.
      if (value.host_process_id !== undefined && String(value.host_process_id) !== String(hostPid)) continue
      const at = Number(value.updated_at) || statSync(path).mtimeMs
      if (selected === undefined || at > selected.at) selected = { at, value }
    } catch { /* one unreadable status file must not hide the others */ }
  }
  if (selected === undefined) return undefined
  return {
    ok: typeof selected.value.ok === 'boolean' ? selected.value.ok : undefined,
    phase: typeof selected.value.phase === 'string' ? selected.value.phase : undefined,
    error: typeof selected.value.error === 'string' ? selected.value.error : undefined,
    message: typeof selected.value.message === 'string' ? selected.value.message : undefined,
    updatedAt: Number.isFinite(selected.at) ? new Date(selected.at).toISOString() : undefined,
  }
}

/** Read one locator file for the local chart service, when it exists. */
function readServiceAddress(): string | undefined {
  const directory = join(klineStateDirectory(), 'runtime', 'services')
  if (!existsSync(directory)) return undefined
  let selected: { at: number; url?: string } | undefined
  for (const name of readdirSync(directory)) {
    if (!name.endsWith('.json')) continue
    const path = join(directory, name)
    try {
      const value = parseJson<{ service_url?: string }>(readFileSync(path, 'utf8'))
      const at = statSync(path).mtimeMs
      if (value?.service_url !== undefined && (selected === undefined || at > selected.at)) {
        selected = { at, url: value.service_url }
      }
    } catch { /* ignore malformed locators */ }
  }
  return selected?.url
}

/** Probe the venv metadata without importing the chart package into the host. */
async function probeVenv(venv: string): Promise<NonNullable<RuntimeStatus['python']> & { deps: NonNullable<RuntimeStatus['deps']> }> {
  const python = venvPython(venv)
  if (!existsSync(python)) throw new Error(`venv Python is missing: ${python}`)
  const script = [
    'import importlib.metadata as m, json, sys',
    'try: talib = m.version("TA-Lib")',
    'except Exception: talib = None',
    'print(json.dumps({"version": sys.version.split()[0], "count": len(list(m.distributions())), "talib": talib}))',
  ].join('\n')
  const result = await run(python, ['-c', script], { timeoutMs: 15_000 })
  if (result.code !== 0) throw new Error(result.stderr.trim() || 'could not read venv metadata')
  const parsed = parseJson<{ version?: string; count?: number; talib?: string | null }>(result.stdout.trim())
  if (parsed?.version === undefined) throw new Error('venv metadata did not report a Python version')
  return {
    version: parsed.version,
    path: python,
    deps: {
      ...(typeof parsed.count === 'number' ? { count: parsed.count } : {}),
      ...(typeof parsed.talib === 'string' ? { talib: parsed.talib } : {}),
    },
  }
}

/** Paths the card and the guidance prompt must agree on. */
export function runtimePaths(baseUrl: string): { cacheDir: string; venv: string; packageRoot?: string } {
  let packageRoot: string | undefined
  try {
    packageRoot = klineRoot(baseUrl)
  } catch {
    // A missing chart package is reported by preparation, not by a path read.
    packageRoot = undefined
  }
  return {
    cacheDir: klineStateDirectory(),
    venv: klineVenvDirectory(),
    ...(packageRoot === undefined ? {} : { packageRoot }),
  }
}

/**
 * Requirements the chart package pulls straight from GitHub.
 *
 * A `name @ https://github.com/...` line bypasses every package index, so no
 * mirror can serve it and `--isolated` cannot rewrite it. Naming these turns
 * "still installing dependencies" from an endless step into a stated fact.
 * @param baseUrl - the bundle module URL, used to resolve the chart package.
 * @returns the direct GitHub requirements, in file order.
 */
export function runtimeRequirements(baseUrl: string): { github: string[] } {
  let text: string
  try {
    text = readFileSync(join(klineRoot(baseUrl), 'requirements.txt'), 'utf8')
  } catch {
    return { github: [] }
  }
  const github = text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('#') && /^[^@\s]+\s*@\s*https?:\/\/github\.com\//i.test(line))
  return { github }
}

/** Interpreter version the venv was created from, read from its config. */
function venvBaseVersion(venv: string): { major: number; minor: number } | undefined {
  try {
    const match = readFileSync(join(venv, 'pyvenv.cfg'), 'utf8').match(/^\s*version\s*=\s*(\d+)\.(\d+)/mi)
    if (match === null) return undefined
    return { major: Number(match[1]), minor: Number(match[2]) }
  } catch {
    return undefined
  }
}

/** Directory an install touches; the deep check's cache key. */
function venvPackagesMtime(venv: string): number {
  for (const candidate of [join(venv, 'lib'), join(venv, 'Lib'), venv]) {
    try { return Math.round(statSync(candidate).mtimeMs) } catch { /* try the next one */ }
  }
  return 0
}

let verifyCache: { key: string; at: number; value: string | undefined } | undefined

/**
 * Check that the environment can actually import the chart stack.
 *
 * A metadata count proves a package is installed, not that it loads: a native
 * extension built for another signing identity, or a wheel installed without
 * its dependency, both pass `importlib.metadata` and fail the chart. Success is
 * cached for a minute; a failure only for a few seconds, so a fix shows up on
 * the next read instead of waiting for the cache to expire.
 * @param venv - the environment to check.
 * @returns the first import failure, or undefined when the stack loads.
 */
async function verifyVenv(venv: string): Promise<string | undefined> {
  const key = `${venv}:${venvPackagesMtime(venv)}`
  const ttl = verifyCache?.value === undefined ? 60_000 : 8_000
  if (verifyCache !== undefined && verifyCache.key === key && Date.now() - verifyCache.at < ttl) {
    return verifyCache.value
  }
  const script = [
    'import importlib',
    'failed = []',
    'for name in ("talib", "ftshare", "mcp", "pydantic", "pydantic_settings"):',
    '    try:',
    '        importlib.import_module(name)',
    '    except Exception as error:',
    '        failed.append(f"{name}: {error}")',
    'print("\\n".join(failed))',
    'raise SystemExit(1 if failed else 0)',
  ].join('\n')
  const result = await run(venvPython(venv), ['-c', script], { timeoutMs: 60_000 })
  const lines = result.stdout.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const value = result.code === 0
    ? undefined
    : (lines[0] ?? result.stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? `退出码 ${result.code}`)
  verifyCache = { key, at: Date.now(), value }
  return value
}

/** Whether the chart service accepts a connection on its locator address. */
async function serviceAnswers(address: string): Promise<boolean> {
  try {
    await fetch(address, { signal: AbortSignal.timeout(1_200) })
    return true
  } catch {
    return false
  }
}

/**
 * Marker the chart launcher writes while its own bootstrap owns the venv.
 *
 * A venv is only complete at the end of pip: the chart backend prepares one in
 * the background while the settings card reads the same directory, so an import
 * failure inside that window means "still installing", not "broken".
 */
const KLINE_BOOTSTRAP_MARKER = '.dsh-kline-bootstrap-running'
/** The launcher treats a marker older than this as abandoned. */
const KLINE_BOOTSTRAP_STALE_MS = 10 * 60_000

/** Whether a live chart bootstrap owns the venv right now. */
function klineBootstrapRunning(venv: string): boolean {
  let text: string
  try {
    text = readFileSync(join(venv, KLINE_BOOTSTRAP_MARKER), 'utf8')
  } catch {
    return false
  }
  const marker = parseJson<{ pid?: number; started_at?: string }>(text)
  const startedAt = Date.parse(marker?.started_at ?? '')
  if (!Number.isFinite(startedAt) || Date.now() - startedAt > KLINE_BOOTSTRAP_STALE_MS) return false
  const pid = Number(marker?.pid)
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

/** Build one observation from the filesystem and the chart's persisted status. */
async function observe(): Promise<RuntimeStatus> {
  const venv = klineVenvDirectory()
  const python = venvPython(venv)
  const backend = readBackendStatus()
  const service = readServiceAddress()
  const updatedAt = new Date().toISOString()
  if (!existsSync(python)) {
    return {
      phase: 'missing', step: 0, totalSteps: TOTAL_STEPS,
      message: 'Python 运行环境尚未配置。',
      updatedAt,
      ...(backend?.error === undefined ? {} : { errorCode: backend.error }),
      service: { status: backend?.phase ?? 'missing', ...(service === undefined ? {} : { address: service }) },
    }
  }
  const base = venvBaseVersion(venv)
  if (base !== undefined && base.major * 100 + base.minor < 311) {
    return {
      phase: 'failed', step: 2, totalSteps: TOTAL_STEPS,
      message: `venv 的解释器是 Python ${base.major}.${base.minor}，低于 3.11。`,
      errorCode: 'PYTHON_VERSION',
      errorHint: '用 3.11 以上的解释器重建 venv；不要使用宿主自带的 Python。',
      updatedAt, venv: { path: venv }, service: { status: backend?.phase ?? 'unknown' },
    }
  }
  let observed: Awaited<ReturnType<typeof probeVenv>>
  try {
    observed = await probeVenv(venv)
  } catch (error) {
    return {
      phase: 'failed',
      step: 2,
      totalSteps: TOTAL_STEPS,
      message: error instanceof Error ? error.message : String(error),
      errorCode: 'VENV_PROBE_FAILED',
      updatedAt,
      venv: { path: venv },
      service: { status: 'unknown' },
    }
  }
  const broken = await verifyVenv(venv)
  if (broken !== undefined) {
    // Another bootstrap may be mid-pip in this same venv: report that progress
    // instead of a broken install the user cannot do anything about.
    if (klineBootstrapRunning(venv)) {
      return {
        phase: 'installing', step: 2, totalSteps: TOTAL_STEPS,
        message: '正在安装运行依赖。',
        updatedAt,
        python: { version: observed.version, path: observed.path },
        venv: { path: venv },
        deps: observed.deps,
        service: { status: backend?.phase ?? 'unknown', ...(service === undefined ? {} : { address: service }) },
      }
    }
    return {
      phase: 'failed', step: 2, totalSteps: TOTAL_STEPS,
      message: `依赖无法导入：${broken}`,
      errorCode: 'DEPS_BROKEN',
      errorHint: '可能仍在安装；稍等几秒会自动重试。',
      updatedAt,
      python: { version: observed.version, path: observed.path },
      venv: { path: venv },
      deps: observed.deps,
      service: { status: backend?.phase ?? 'unknown', ...(service === undefined ? {} : { address: service }) },
    }
  }
  const ready = backend?.ok === true
  if (ready && service !== undefined && !(await serviceAnswers(service))) {
    return {
      phase: 'failed', step: 2, totalSteps: TOTAL_STEPS,
      message: '运行服务没有响应。',
      errorCode: 'SERVICE_UNREACHABLE',
      errorHint: '重开 DSH 后重新检测；解释器和依赖不用重装。',
      updatedAt,
      python: { version: observed.version, path: observed.path },
      venv: { path: venv },
      deps: observed.deps,
      service: { status: 'unreachable', address: service },
    }
  }
  return {
    phase: ready ? 'ready' : 'starting',
    step: ready ? TOTAL_STEPS : 2,
    totalSteps: TOTAL_STEPS,
    message: ready ? '运行环境已就绪。' : (backend?.message ?? '正在等待运行服务。'),
    updatedAt,
    python: { version: observed.version, path: observed.path },
    venv: { path: venv },
    deps: observed.deps,
    service: {
      status: ready ? 'running' : (backend?.phase ?? 'starting'),
      ...(service === undefined ? {} : { address: service }),
      ...(backend?.updatedAt === undefined ? {} : { checkedAt: backend.updatedAt }),
    },
  }
}

/**
 * Read a cached observation; the browser may poll roughly once a second.
 *
 * A finished failure survives the next poll: the observation of a directory
 * with no venv is always `missing`, which would erase the error code and the
 * next step the card is showing. A successful observation always wins, and an
 * explicit fresh read drops the retained failure — that is what "check again"
 * is for.
 * @param options - `fresh` forces a read that replaces the retained failure.
 * @returns the status the card should render.
 */
export async function collectRuntimeStatus(options: { fresh?: boolean } = {}): Promise<RuntimeStatus> {
  if (job !== undefined) return current ?? (await observe())
  const venv = klineVenvDirectory()
  let observed: RuntimeStatus
  try {
    const key = `${venv}:${statSync(venv).mtimeMs}`
    if (probeCache !== undefined && probeCache.key === key && Date.now() - probeCache.at < 1_500) {
      observed = probeCache.value
    } else {
      observed = await observe()
      probeCache = { key, at: Date.now(), value: observed }
    }
  } catch {
    observed = await observe()
  }
  const retained = current?.phase === 'failed' || current?.phase === 'cancelled'
  if (!options.fresh && retained && observed.phase === 'missing') return current as RuntimeStatus
  current = observed
  return observed
}

function setStatus(patch: Partial<RuntimeStatus>): RuntimeStatus {
  current = {
    ...(current ?? { phase: 'installing', step: 0, totalSteps: TOTAL_STEPS, message: '', updatedAt: new Date().toISOString() }),
    ...patch,
    updatedAt: new Date().toISOString(),
  }
  return current
}

/** Kill the live child process, if the job still owns one. */
function killChild(): void {
  const child = job?.child
  if (child === undefined || child.killed) return
  try { child.kill('SIGKILL') } catch { /* the process may already be gone */ }
}

/**
 * Cancel the live preparation job.
 *
 * Cancelling aborts the download and the bootstrap child; the partial file
 * stays on disk so the next attempt resumes instead of restarting.
 * @returns the status the card should now render.
 */
export function cancelRuntimeInstall(): RuntimeStatus {
  if (job === undefined) return current ?? { phase: 'missing', step: 0, totalSteps: TOTAL_STEPS, message: '没有正在进行的准备任务。', updatedAt: new Date().toISOString() }
  job.controller.abort()
  killChild()
  return setStatus({
    phase: 'cancelled', message: '已取消准备。再次配置会从断点继续。',
    errorCode: 'CANCELLED', errorHint: '断点已保留，重新点「自动配置」即可继续。',
    detail: undefined, progress: undefined, received: undefined, total: undefined, rate: undefined,
  })
}

/**
 * Start one preparation job; a repeated call joins the live job.
 * @param ctx - host context with the named logger.
 * @param baseUrl - the bundle module URL, used to resolve the chart package.
 * @returns the status to render immediately.
 */
export function startRuntimeInstall(ctx: RuntimeContext, baseUrl: string): RuntimeStatus {
  if (job !== undefined) {
    return current ?? { phase: 'installing', step: 0, totalSteps: TOTAL_STEPS, message: '正在准备运行环境。', updatedAt: new Date().toISOString() }
  }
  const runId = randomUUID()
  const controller = new AbortController()
  // Own the job before the first await: the download reads this signal, and a
  // cancel that arrives during the synchronous setup must still reach it.
  job = { runId, controller }
  const logger = typeof ctx.logger === 'function' ? ctx.logger() : ctx.logger
  current = {
    phase: 'installing', step: 0, totalSteps: TOTAL_STEPS,
    message: '正在检查运行环境。', runId, updatedAt: new Date().toISOString(),
  }
  logger?.info('runtime.install.start', { runId })
  void (async () => {
    try {
      setStatus({ step: 0, message: '正在准备 Python 运行环境。', detail: undefined, progress: 0 })
      logger?.info('runtime.python.prepare.start', { runId, release: PYTHON_RELEASE, package: PYTHON_PACKAGE })
      const explicit = String(process.env.DSH_KLINE_PYTHON ?? '').trim()
      const python = explicit !== '' && existsSync(explicit)
        ? explicit
        : bundledWindowsPython() ?? installedPython() ?? await installPython(setStatus, logger)
      logger?.info('runtime.python.prepare.result', { runId, python })
      setStatus({ step: 1, message: '正在安装运行依赖。', detail: '依赖安装可能需要几分钟。', python: { version: '', path: python }, progress: undefined })
      logger?.info('runtime.venv.prepare.start', { runId })
      await bootstrapKline(baseUrl, python, runId, logger, chunk => {
        const line = lastLine(chunk)
        if (line !== undefined) setStatus({ message: '正在安装运行依赖。', detail: line, progress: undefined })
      })
      setStatus({ step: 2, message: '正在校验运行环境。', venv: { path: klineVenvDirectory() } })
      logger?.info('runtime.verify.start', { runId })
      const observed = await observe()
      current = { ...observed, runId: observed.phase === 'ready' ? undefined : runId }
      if (observed.phase === 'ready') logger?.info('runtime.ready', { runId })
      else logger?.warn('runtime.verify.deferred', { runId, phase: observed.phase, message: observed.message })
    } catch (error) {
      if (controller.signal.aborted || (error instanceof RuntimeFailure && error.code === 'CANCELLED')) {
        logger?.info('runtime.cancel', { runId })
        current = {
          ...(current ?? {}),
          phase: 'cancelled', errorCode: 'CANCELLED',
          message: '已取消准备。再次配置会从断点继续。',
          errorHint: '断点已保留，重新点「自动配置」即可继续。',
          runId, updatedAt: new Date().toISOString(),
        }
        return
      }
      const failure = error instanceof RuntimeFailure
        ? error
        : (error as { code?: string } | undefined)?.code === 'ENOSPC'
          ? new RuntimeFailure('DISK_FULL', '磁盘空间不足。', '清理空间后重试，已下载的部分会保留。')
          : new RuntimeFailure('RUNTIME_PREPARE_FAILED', error instanceof Error ? error.message : String(error))
      logger?.error('runtime.failed', { runId, errorCode: failure.code, message: failure.message })
      current = {
        ...(current ?? {}),
        phase: 'failed', step: current?.step ?? 0, totalSteps: TOTAL_STEPS,
        message: failure.message, errorCode: failure.code,
        ...(failure.hint === undefined ? {} : { errorHint: failure.hint }),
        detail: undefined, progress: undefined, received: undefined, total: undefined, rate: undefined,
        runId, updatedAt: new Date().toISOString(),
      }
    } finally {
      job = undefined
      probeCache = undefined
    }
  })()
  return current
}
