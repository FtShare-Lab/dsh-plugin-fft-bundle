/**
 * Runtime environment status and preparation for the interactive chart stack.
 *
 * The browser card never runs uv or pip. This host module owns one job at a
 * time, writes stage events through the host logger so the existing FT log
 * export captures them, and prepares the same default venv the chart launcher
 * already looks for. Nothing here is a second package resolver: uv installs a
 * private Python, then the chart package's own `--bootstrap-runtime` mode
 * installs its requirements.
 *
 * @module @dsh-ft/finance-all-in-one/runtime
 */
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
/** Exact Fetch route the browser card reads and starts. */
export const RUNTIME_ROUTE = '/api/ft-runtime';
/** uv release this module pins. Bump together with the checked-in download URL. */
const UV_VERSION = '0.13.13';
const UV_BASE = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}`;
const PYTHON_SERIES = '3.12';
const TOTAL_STEPS = 3;
let current;
let job;
let probeCache;
/** Read `$DSH_HOME`, falling back to the host default. */
function dshHome() {
    return resolve(process.env.DSH_HOME || join(homedir(), '.dsh'));
}
/** Private runtime root used by this bundle, outside uv's disposable cache. */
function runtimeRoot() {
    return join(dshHome(), 'runtimes');
}
function uvDirectory() {
    return join(runtimeRoot(), 'uv', UV_VERSION);
}
function pythonDirectory() {
    return join(runtimeRoot(), 'python');
}
function uvCacheDirectory() {
    return join(dshHome(), 'cache', 'uv');
}
/** Target triple used by uv's release assets. */
function uvTarget(platform = process.platform, arch = process.arch) {
    const windows = platform === 'win32';
    const table = {
        'darwin-arm64': 'aarch64-apple-darwin',
        'darwin-x64': 'x86_64-apple-darwin',
        'linux-x64': 'x86_64-unknown-linux-gnu',
        'linux-arm64': 'aarch64-unknown-linux-gnu',
        'win32-x64': 'x86_64-pc-windows-msvc',
        'win32-arm64': 'aarch64-pc-windows-msvc',
    };
    const target = table[`${platform}-${arch}`];
    if (target === undefined)
        throw new Error(`unsupported platform for uv: ${platform}-${arch}`);
    return { name: target, archive: windows ? '.zip' : '.tar.gz' };
}
/** Split a JSON line, returning undefined for non-JSON noise. */
function parseJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}
/** Reduce a noisy child chunk to one readable status detail. */
function lastLine(chunk) {
    const line = chunk.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).map(value => value.trim()).filter(Boolean).at(-1);
    return line === undefined ? undefined : line.slice(0, 160);
}
/** Run one child process, capture bounded output, and never use a shell. */
function run(command, args, options = {}) {
    return new Promise((resolvePromise, reject) => {
        const child = spawn(command, [...args], {
            cwd: options.cwd,
            env: options.env ?? process.env,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timer = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            child.kill('SIGKILL');
            reject(new Error(`${command} timed out after ${options.timeoutMs ?? 120_000}ms`));
        }, options.timeoutMs ?? 120_000);
        child.stdout.on('data', (chunk) => {
            const text = chunk.toString();
            stdout = (stdout + text).slice(-16_384);
            options.onStdout?.(text);
        });
        child.stderr.on('data', (chunk) => {
            const text = chunk.toString();
            stderr = (stderr + text).slice(-16_384);
            options.onStderr?.(text);
        });
        child.once('error', error => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        });
        child.once('exit', code => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolvePromise({ code: code ?? 1, stdout, stderr });
        });
    });
}
/** Fetch a URL, fail on a non-2xx status, and return its bytes. */
async function download(url, onProgress) {
    const response = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'dsh-ft-runtime' } });
    if (!response.ok)
        throw new Error(`download failed (${response.status}): ${url}`);
    const totalHeader = Number(response.headers.get('content-length'));
    const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : undefined;
    if (response.body === null)
        return Buffer.from(await response.arrayBuffer());
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        const chunk = Buffer.from(value);
        chunks.push(chunk);
        received += chunk.length;
        onProgress?.(received, total);
    }
    return Buffer.concat(chunks);
}
/** Verify the release's sidecar checksum before executing anything. */
async function verifiedDownload(url, expectedName, onProgress) {
    const sidecar = await download(`${url}.sha256`);
    const expected = sidecar.toString('utf8').trim().split(/\s+/)[0]?.toLowerCase();
    if (expected === undefined || !/^[a-f0-9]{64}$/.test(expected)) {
        throw new Error(`invalid checksum sidecar for ${expectedName}`);
    }
    const bytes = await download(url, onProgress);
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== expected)
        throw new Error(`checksum mismatch for ${expectedName}`);
    return bytes;
}
/** Find one file below a directory without following symlinks. */
function findFile(directory, name) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isFile() && entry.name === name)
            return path;
        if (entry.isDirectory()) {
            const found = findFile(path, name);
            if (found !== undefined)
                return found;
        }
    }
    return undefined;
}
/** Download and unpack uv once; the binary is private to this installation. */
async function ensureUv(onProgress) {
    const target = uvTarget();
    const destination = join(uvDirectory(), target.name);
    const binary = join(destination, process.platform === 'win32' ? 'uv.exe' : 'uv');
    if (existsSync(binary))
        return binary;
    mkdirSync(destination, { recursive: true });
    const temporary = await mkdtemp(join(tmpdir(), 'dsh-ft-uv-'));
    try {
        const name = `uv-${target.name}${target.archive}`;
        const bytes = await verifiedDownload(`${UV_BASE}/${name}`, name, onProgress);
        const archive = join(temporary, name);
        writeFileSync(archive, bytes);
        const extracted = join(temporary, 'extracted');
        mkdirSync(extracted, { recursive: true });
        const tar = await run('tar', ['-xf', archive, '-C', extracted], { timeoutMs: 120_000 });
        if (tar.code !== 0)
            throw new Error(`could not unpack uv: ${tar.stderr.trim()}`);
        const found = findFile(extracted, process.platform === 'win32' ? 'uv.exe' : 'uv');
        if (found === undefined)
            throw new Error('uv archive did not contain the uv executable');
        writeFileSync(binary, readFileSync(found));
        if (process.platform !== 'win32')
            chmodSync(binary, 0o755);
        return binary;
    }
    finally {
        await rm(temporary, { recursive: true, force: true }).catch(() => { });
    }
}
/** Install the pinned private Python with uv and return its executable. */
async function ensurePython(uv, onData) {
    mkdirSync(pythonDirectory(), { recursive: true });
    const env = {
        ...process.env,
        UV_CACHE_DIR: uvCacheDirectory(),
        UV_PYTHON_INSTALL_DIR: pythonDirectory(),
    };
    mkdirSync(uvCacheDirectory(), { recursive: true });
    const install = await run(uv, ['python', 'install', PYTHON_SERIES, '--install-dir', pythonDirectory(), '--no-bin'], {
        env,
        timeoutMs: 10 * 60_000,
        onStdout: onData,
        onStderr: onData,
    });
    if (install.code !== 0)
        throw new Error(`uv python install failed: ${install.stderr.trim()}`);
    const find = await run(uv, ['python', 'find', PYTHON_SERIES], { env, timeoutMs: 30_000 });
    const path = find.stdout.trim().split(/\r?\n/).at(-1)?.trim();
    if (find.code !== 0 || path === undefined || path === '' || !existsSync(path)) {
        throw new Error(`uv could not locate the installed Python: ${find.stderr.trim()}`);
    }
    return path;
}
/** Locate the installed chart package from this bundle's own resolution path. */
function klineRoot(baseUrl) {
    const override = String(process.env.DSH_KLINE_PACKAGE_ROOT ?? '').trim();
    if (override !== '')
        return resolve(override);
    const require = createRequire(baseUrl);
    return dirname(require.resolve('@ftshare-lab/dsh-kline/package.json'));
}
/** Default cache directory the chart launcher reads; mirrors its rules. */
function klineStateDirectory() {
    const explicit = String(process.env.DSH_KLINE_CACHE_DIR ?? '').trim();
    if (explicit !== '')
        return resolve(explicit);
    if (process.platform === 'win32') {
        return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'dsh_kline');
    }
    return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'dsh_kline');
}
function klineVenvDirectory() {
    const explicit = String(process.env.DSH_KLINE_VENV ?? '').trim();
    return explicit !== '' ? resolve(explicit) : join(klineStateDirectory(), 'venv');
}
function venvPython(venv) {
    return process.platform === 'win32'
        ? join(venv, 'Scripts', 'python.exe')
        : join(venv, 'bin', 'python');
}
/** Prepare the chart's own venv through its launcher, not a copied requirements list. */
async function bootstrapKline(baseUrl, python, runId, logger, onData) {
    const root = klineRoot(baseUrl);
    const launcher = join(root, 'scripts', 'run-dsh-kline.mjs');
    if (!existsSync(launcher))
        throw new Error(`chart launcher is missing: ${launcher}`);
    const env = {
        ...process.env,
        DSH_KLINE_PYTHON: python,
        DSH_KLINE_RUNTIME_MODE: 'auto',
        DSH_KLINE_DEFER_BOOTSTRAP: '0',
    };
    delete env.DSH_KLINE_VENV;
    const result = await new Promise((resolvePromise, reject) => {
        const child = spawn(process.execPath, [launcher, '--bootstrap-runtime'], {
            cwd: root,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('chart runtime preparation timed out'));
        }, 20 * 60_000);
        child.stdout.on('data', (chunk) => {
            const text = chunk.toString();
            stdout = (stdout + text).slice(-16_384);
            onData?.(text);
        });
        child.stderr.on('data', (chunk) => {
            const text = chunk.toString();
            stderr = (stderr + text).slice(-16_384);
            onData?.(text);
        });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('exit', code => {
            clearTimeout(timer);
            resolvePromise({ code: code ?? 1, stdout, stderr });
        });
    });
    if (result.code !== 0) {
        const tail = result.stderr.trim().split(/\r?\n/).slice(-8).join('\n');
        logger?.error('runtime.deps.install.failed', { runId, exitCode: result.code, tail });
        throw new Error(`chart dependency preparation failed: ${tail || `exit ${result.code}`}`);
    }
    logger?.info('runtime.deps.install.result', { runId, venv: klineVenvDirectory() });
}
/** Read the latest backend status the chart shim persists for this host. */
function readBackendStatus() {
    const directory = join(klineStateDirectory(), 'logs');
    if (!existsSync(directory))
        return undefined;
    const hostPid = String(process.env.DSH_KLINE_HOST_PID || process.pid);
    const preferred = `backend-${hostPid}.json`;
    let selected;
    for (const name of readdirSync(directory)) {
        if (!name.startsWith('backend-') || !name.endsWith('.json'))
            continue;
        if (name !== preferred && existsSync(join(directory, preferred)))
            continue;
        const path = join(directory, name);
        try {
            const value = parseJson(readFileSync(path, 'utf8'));
            if (value === undefined)
                continue;
            const at = Number(value.updated_at) || statSync(path).mtimeMs;
            if (selected === undefined || at > selected.at)
                selected = { at, value };
        }
        catch { /* one unreadable status file must not hide the others */ }
    }
    if (selected === undefined)
        return undefined;
    return {
        ok: typeof selected.value.ok === 'boolean' ? selected.value.ok : undefined,
        phase: typeof selected.value.phase === 'string' ? selected.value.phase : undefined,
        error: typeof selected.value.error === 'string' ? selected.value.error : undefined,
        message: typeof selected.value.message === 'string' ? selected.value.message : undefined,
        updatedAt: Number.isFinite(selected.at) ? new Date(selected.at).toISOString() : undefined,
    };
}
/** Read one locator file for the local chart service, when it exists. */
function readServiceAddress() {
    const directory = join(klineStateDirectory(), 'runtime', 'services');
    if (!existsSync(directory))
        return undefined;
    let selected;
    for (const name of readdirSync(directory)) {
        if (!name.endsWith('.json'))
            continue;
        const path = join(directory, name);
        try {
            const value = parseJson(readFileSync(path, 'utf8'));
            const at = statSync(path).mtimeMs;
            if (value?.service_url !== undefined && (selected === undefined || at > selected.at)) {
                selected = { at, url: value.service_url };
            }
        }
        catch { /* ignore malformed locators */ }
    }
    return selected?.url;
}
/** Probe the venv metadata without importing the chart package into the host. */
async function probeVenv(venv) {
    const python = venvPython(venv);
    if (!existsSync(python))
        throw new Error(`venv Python is missing: ${python}`);
    const script = [
        'import importlib.metadata as m, json, sys',
        'try: talib = m.version("TA-Lib")',
        'except Exception: talib = None',
        'print(json.dumps({"version": sys.version.split()[0], "count": len(list(m.distributions())), "talib": talib}))',
    ].join('\n');
    const result = await run(python, ['-c', script], { timeoutMs: 15_000 });
    if (result.code !== 0)
        throw new Error(result.stderr.trim() || 'could not read venv metadata');
    const parsed = parseJson(result.stdout.trim());
    if (parsed?.version === undefined)
        throw new Error('venv metadata did not report a Python version');
    return {
        version: parsed.version,
        path: python,
        deps: {
            ...(typeof parsed.count === 'number' ? { count: parsed.count } : {}),
            ...(typeof parsed.talib === 'string' ? { talib: parsed.talib } : {}),
        },
    };
}
/** Build one observation from the filesystem and the chart's persisted status. */
async function observe() {
    const venv = klineVenvDirectory();
    const python = venvPython(venv);
    const backend = readBackendStatus();
    const service = readServiceAddress();
    if (!existsSync(python)) {
        return {
            phase: 'missing', step: 0, totalSteps: TOTAL_STEPS,
            message: 'Python 运行环境尚未配置。',
            updatedAt: new Date().toISOString(),
            ...(backend?.error === undefined ? {} : { errorCode: backend.error }),
            service: { status: backend?.phase ?? 'missing', ...(service === undefined ? {} : { address: service }) },
        };
    }
    try {
        const observed = await probeVenv(venv);
        const ready = backend?.ok === true;
        return {
            phase: ready ? 'ready' : 'starting',
            step: ready ? TOTAL_STEPS : 2,
            totalSteps: TOTAL_STEPS,
            message: ready ? '运行环境已就绪。' : (backend?.message ?? '正在等待运行服务。'),
            updatedAt: new Date().toISOString(),
            python: { version: observed.version, path: observed.path },
            venv: { path: venv },
            deps: observed.deps,
            service: {
                status: ready ? 'running' : (backend?.phase ?? 'starting'),
                ...(service === undefined ? {} : { address: service }),
                ...(backend?.updatedAt === undefined ? {} : { checkedAt: backend.updatedAt }),
            },
        };
    }
    catch (error) {
        return {
            phase: 'failed',
            step: 2,
            totalSteps: TOTAL_STEPS,
            message: error instanceof Error ? error.message : String(error),
            errorCode: 'VENV_PROBE_FAILED',
            updatedAt: new Date().toISOString(),
            venv: { path: venv },
            service: { status: 'unknown' },
        };
    }
}
/** Read a cached observation; the browser may poll roughly once a second. */
export async function collectRuntimeStatus() {
    if (job !== undefined)
        return current ?? (await observe());
    const venv = klineVenvDirectory();
    try {
        const key = `${venv}:${statSync(venv).mtimeMs}`;
        if (probeCache !== undefined && probeCache.key === key && Date.now() - probeCache.at < 1_500)
            return probeCache.value;
        const value = await observe();
        probeCache = { key, at: Date.now(), value };
        current = value;
        return value;
    }
    catch {
        const value = await observe();
        current = value;
        return value;
    }
}
function setStatus(patch) {
    current = {
        ...(current ?? { phase: 'installing', step: 0, totalSteps: TOTAL_STEPS, message: '', updatedAt: new Date().toISOString() }),
        ...patch,
        updatedAt: new Date().toISOString(),
    };
    return current;
}
/** Start one preparation job; repeated POSTs join the live job. */
export function startRuntimeInstall(ctx, baseUrl) {
    if (job !== undefined)
        return current ?? { phase: 'installing', step: 0, totalSteps: TOTAL_STEPS, message: '正在准备运行环境。', updatedAt: new Date().toISOString() };
    const runId = randomUUID();
    const logger = typeof ctx.logger === 'function' ? ctx.logger() : ctx.logger;
    current = {
        phase: 'installing', step: 0, totalSteps: TOTAL_STEPS,
        message: '正在检查运行环境。', runId, updatedAt: new Date().toISOString(),
    };
    logger?.info('runtime.install.start', { runId });
    const promise = (async () => {
        try {
            setStatus({ step: 0, message: '正在下载运行组件。', detail: undefined, progress: 0 });
            logger?.info('runtime.python.prepare.start', { runId, uvVersion: UV_VERSION });
            const uv = await ensureUv((received, total) => {
                setStatus({
                    message: '正在下载运行组件。',
                    progress: total === undefined ? undefined : Math.min(1, received / total),
                    detail: total === undefined ? '正在下载…' : `${Math.round(received / total * 100)}%`,
                });
            });
            setStatus({ message: '正在准备 Python 3.12。', detail: '正在下载 Python…', progress: undefined });
            const python = await ensurePython(uv, chunk => {
                const line = lastLine(chunk);
                if (line !== undefined)
                    setStatus({ message: '正在准备 Python 3.12。', detail: line, progress: undefined });
            });
            logger?.info('runtime.python.prepare.result', { runId, python });
            setStatus({ step: 1, message: '正在安装运行依赖。', detail: '依赖安装可能需要几分钟。', python: { version: '', path: python }, progress: undefined });
            logger?.info('runtime.venv.prepare.start', { runId });
            await bootstrapKline(baseUrl, python, runId, logger, chunk => {
                const line = lastLine(chunk);
                if (line !== undefined)
                    setStatus({ message: '正在安装运行依赖。', detail: line, progress: undefined });
            });
            setStatus({ step: 2, message: '正在校验运行环境。', venv: { path: klineVenvDirectory() } });
            logger?.info('runtime.verify.start', { runId });
            const observed = await observe();
            current = { ...observed, runId: observed.phase === 'ready' ? undefined : runId };
            if (observed.phase === 'ready')
                logger?.info('runtime.ready', { runId });
            else
                logger?.warn('runtime.verify.deferred', { runId, phase: observed.phase, message: observed.message });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger?.error('runtime.failed', { runId, errorCode: 'RUNTIME_PREPARE_FAILED', message });
            current = {
                ...(current ?? {}),
                phase: 'failed', step: current?.step ?? 0, totalSteps: TOTAL_STEPS,
                message: '运行环境准备失败。', errorCode: 'RUNTIME_PREPARE_FAILED',
                runId, updatedAt: new Date().toISOString(),
            };
        }
        finally {
            job = undefined;
            probeCache = undefined;
        }
    })();
    job = { runId };
    void promise;
    return current;
}
