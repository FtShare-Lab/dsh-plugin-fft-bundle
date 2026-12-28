/**
 * Faio anonymous usage telemetry core.
 *
 * - Opt-out: FAIO_TELEMETRY=off (CI and node test runner are always disabled).
 * - Separate anonymous install id in ~/.dsh/.dsh-fft-telemetry/install-id, not
 *   the key-access installation.json id.
 * - Events are buffered and POSTed in batches to the SCF receiver, which writes
 *   JSONL to COS. Failures never affect product behavior.
 * - Pending and deferred events are persisted so a process exit or a request in
 *   flight does not lose events; the same batch id is reused on retry, and the
 *   receiver overwrites the same COS object (idempotent).
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { manifest as declaredManifest } from './manifest.js';
export const TELEMETRY_ROUTE = '/api/ft-telemetry/event';
export const TELEMETRY_SETTINGS_ROUTE = '/api/ft-telemetry/settings';
export const DEFAULT_TELEMETRY_ENDPOINT = 'https://1300844154-kt6zswlydv.ap-guangzhou.tencentscf.com/v1/events';
export const ALLOWED_EVENTS = new Set([
    'first_seen',
    'onboarding_shown',
    'onboarding_action',
    'key_guide_shown',
    'key_apply_click',
    'key_result',
    'first_data_ok',
    'runtime_result',
    'finance_session',
    'finance_message',
    'watchlist_open',
    'watchlist_action',
    'paper_open',
    'paper_action',
    'data_daily',
]);
const ONCE_EVENTS = new Set(['first_seen', 'first_data_ok']);
const DATA_STATES = ['available', 'empty', 'denied', 'failed'];
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DEFAULT_FLUSH_DELAY_MS = 5 * 60_000;
const DEFAULT_RETRY_DELAY_MS = 10_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;
/** Must match the receiver's MAX_EVENTS (200); larger batches are rejected with 400. */
export const MAX_PENDING_EVENTS = 200;
const INSTALL_ID_RE = /^[A-Za-z0-9_-]{8,64}$/u;
const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const RUNTIME_ERROR_CODES = new Set([
    'CANCELLED', 'CHECKSUM_MISMATCH', 'DEPS_BROKEN', 'DEPS_FAILED', 'DEPS_TIMEOUT',
    'DISK_FULL', 'EXTRACT_FAILED', 'INVALID_CONFIG', 'KLINE_PACKAGE_MISSING', 'NET_DNS',
    'NET_FAILED', 'NET_TIMEOUT', 'NET_TLS', 'PYTHON_BROKEN', 'PYTHON_VERSION',
    'RUNTIME_PREPARE_FAILED', 'UNSUPPORTED_PLATFORM', 'VENV_PROBE_FAILED',
]);
const ENTRY_SET = new Set(['settings', 'watchlist', 'paper']);
const APPLY_ENTRY_SET = new Set(['welcome', 'settings', 'watchlist', 'paper']);
const KEY_STATUS_SET = new Set(['not_tested', 'not_run', 'passed', 'limited', 'key_invalid', 'partial', 'failed', 'superseded']);
const WATCHLIST_ACTION_SET = new Set(['add', 'remove', 'move', 'group_create', 'group_rename', 'group_delete', 'reorder', 'import']);
const PAPER_ACTION_SET = new Set(['order_place', 'order_cancel', 'review']);
const ACTOR_SET = new Set(['human', 'agent']);
const RESULT_SET = new Set(['ok', 'fail']);
const RUNTIME_RESULT_SET = new Set(['ready', 'failed', 'cancelled']);
function dayString(ms) {
    return new Date(ms + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}
function cleanProps(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
}
function cleanEnum(value, allowed) {
    return typeof value === 'string' && allowed.has(value) ? value : undefined;
}
/** Host-side allowlist: keep the same fields the SCF receiver accepts. */
export function sanitizeTelemetryProps(event, value) {
    const raw = cleanProps(value);
    switch (event) {
        case 'onboarding_action': {
            const action = cleanEnum(raw.action, new Set(['settings', 'skip', 'close']));
            return action === undefined ? {} : { action };
        }
        case 'key_guide_shown': {
            const entry = cleanEnum(raw.entry, ENTRY_SET);
            return entry === undefined ? {} : { entry };
        }
        case 'key_apply_click': {
            const entry = cleanEnum(raw.entry, APPLY_ENTRY_SET);
            return entry === undefined ? {} : { entry };
        }
        case 'key_result': {
            const out = {};
            const trigger = cleanEnum(raw.trigger, new Set(['save', 'test']));
            if (trigger !== undefined)
                out.trigger = trigger;
            const save = cleanEnum(raw.save, new Set(['ok', 'fail', 'none']));
            if (save !== undefined)
                out.save = save;
            const status = cleanEnum(raw.status, KEY_STATUS_SET);
            if (status !== undefined)
                out.status = status;
            return out;
        }
        case 'runtime_result': {
            const out = {};
            const result = cleanEnum(raw.result, RUNTIME_RESULT_SET);
            if (result !== undefined)
                out.result = result;
            const code = cleanEnum(raw.code, RUNTIME_ERROR_CODES)
                ?? (typeof raw.code === 'string' && /^HTTP_[1-5]\d\d$/u.test(raw.code) ? raw.code : undefined);
            if (code !== undefined)
                out.code = code;
            return out;
        }
        case 'watchlist_action': {
            const out = {};
            const action = cleanEnum(raw.action, WATCHLIST_ACTION_SET);
            if (action !== undefined)
                out.action = action;
            const actor = cleanEnum(raw.actor, ACTOR_SET);
            if (actor !== undefined)
                out.actor = actor;
            const result = cleanEnum(raw.result, RESULT_SET);
            if (result !== undefined)
                out.result = result;
            return out;
        }
        case 'paper_action': {
            const out = {};
            const action = cleanEnum(raw.action, PAPER_ACTION_SET);
            if (action !== undefined)
                out.action = action;
            const actor = cleanEnum(raw.actor, ACTOR_SET);
            if (actor !== undefined)
                out.actor = actor;
            const asset = cleanEnum(raw.asset, new Set(['stock', 'futures']));
            if (asset !== undefined)
                out.asset = asset;
            const result = cleanEnum(raw.result, RESULT_SET);
            if (result !== undefined)
                out.result = result;
            return out;
        }
        case 'data_daily': {
            const out = {};
            if (typeof raw.day === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(raw.day))
                out.day = raw.day;
            for (const field of DATA_STATES) {
                const count = raw[field];
                if (typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= 1e9)
                    out[field] = count;
            }
            return out;
        }
        default:
            return {};
    }
}
function cleanEventList(value) {
    if (!Array.isArray(value))
        return [];
    const events = [];
    for (const item of value) {
        if (item === null || typeof item !== 'object')
            continue;
        const event = item;
        if (typeof event.event !== 'string' || !ALLOWED_EVENTS.has(event.event))
            continue;
        if (typeof event.ts !== 'number' || !Number.isFinite(event.ts))
            continue;
        events.push({ event: event.event, ts: event.ts, props: sanitizeTelemetryProps(event.event, event.props) });
    }
    return events.slice(-MAX_PENDING_EVENTS);
}
function readBatch(value) {
    if (value === null || typeof value !== 'object')
        return undefined;
    const raw = value;
    if (typeof raw.batchId !== 'string' || !BATCH_ID_RE.test(raw.batchId))
        return undefined;
    const events = cleanEventList(raw.events);
    if (events.length === 0)
        return undefined;
    return { batchId: raw.batchId, events };
}
function readState(path) {
    const fallback = { sentOnce: [], guides: [], deferred: [], enabled: true };
    if (!existsSync(path))
        return { state: fallback, corrupt: false };
    try {
        const parsed = JSON.parse(readFileSync(path, 'utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
            return { state: { ...fallback, enabled: false }, corrupt: true };
        if (parsed.enabled !== undefined && typeof parsed.enabled !== 'boolean')
            return { state: { ...fallback, enabled: false }, corrupt: true };
        const pending = readBatch(parsed.pending);
        const deferred = cleanEventList(parsed.deferred);
        const state = {
            sentOnce: Array.isArray(parsed.sentOnce) ? parsed.sentOnce.filter(x => typeof x === 'string' && x.length <= 128) : [],
            guides: Array.isArray(parsed.guides) ? parsed.guides.filter(x => typeof x === 'string' && x.length <= 128) : [],
            deferred,
            enabled: parsed.enabled !== false,
        };
        if (pending !== undefined)
            state.pending = pending;
        // A crash while a send was in flight may leave both pending and deferred:
        // merge them under the pending batch id so the retry overwrites one object.
        if (pending !== undefined && state.deferred.length > 0) {
            state.pending = { batchId: pending.batchId, events: [...pending.events, ...state.deferred].slice(0, MAX_PENDING_EVENTS) };
            state.deferred = [];
        }
        return { state, corrupt: false };
    }
    catch {
        return { state: { ...fallback, enabled: false }, corrupt: true };
    }
}
function writeState(path, state) {
    try {
        const tmp = `${path}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
        renameSync(tmp, path);
    }
    catch {
        /* telemetry storage failures are silent */
    }
}
function loadIdentity(root, randomId, fileMode) {
    try {
        mkdirSync(root, { recursive: true, mode: 0o700 });
        const file = join(root, 'install-id');
        try {
            const existing = readFileSync(file, 'utf8').trim();
            if (INSTALL_ID_RE.test(existing))
                return { installId: existing, isNewInstall: false };
        }
        catch {
            /* create below */
        }
        const installId = randomId();
        if (!INSTALL_ID_RE.test(installId))
            return undefined;
        writeFileSync(file, installId, { mode: fileMode });
        return { installId, isNewInstall: true };
    }
    catch {
        return undefined;
    }
}
/** Clear persisted pending work when the user opts out through the environment. */
function clearPersistedPending(statePath) {
    try {
        if (!existsSync(statePath))
            return;
        const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
            return;
        if (!('pending' in parsed) && !('deferred' in parsed))
            return;
        delete parsed.pending;
        delete parsed.deferred;
        writeState(statePath, parsed);
    }
    catch {
        /* never throw from an opt-out path */
    }
}
const DISABLED_SERVICE = {
    installId: '',
    isNewInstall: false,
    emit: () => false,
    recordData() { },
    async flush() { },
    isAvailable: () => false,
    isEnabled: () => false,
    setEnabled: () => false,
    dispose() { },
};
/** Never throws: a broken DSH_HOME must not stop the finance plugin from loading. */
export function createTelemetry(options = {}) {
    try {
        return createTelemetryInner(options);
    }
    catch {
        return DISABLED_SERVICE;
    }
}
function createTelemetryInner(options) {
    const env = options.env ?? process.env;
    const home = options.home ?? resolve(env.DSH_HOME || join(homedir(), '.dsh'));
    const root = join(home, '.dsh-fft-telemetry');
    const statePath = join(root, 'state.json');
    const envOff = env.FAIO_TELEMETRY === 'off';
    if (envOff) {
        clearPersistedPending(statePath);
        return DISABLED_SERVICE;
    }
    if (env.CI || env.NODE_TEST_CONTEXT)
        return DISABLED_SERVICE;
    const endpoint = options.endpoint ?? env.FAIO_TELEMETRY_ENDPOINT ?? DEFAULT_TELEMETRY_ENDPOINT;
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    const now = options.now ?? (() => Date.now());
    const randomId = options.randomId ?? randomUUID;
    const envFlushDelay = Number(env.FAIO_TELEMETRY_FLUSH_MS);
    const flushDelayMs = options.flushDelayMs ?? (Number.isFinite(envFlushDelay) && envFlushDelay >= 1000 ? envFlushDelay : DEFAULT_FLUSH_DELAY_MS);
    const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    const read = readState(statePath);
    const state = read.state;
    const version = typeof declaredManifest?.version === 'string' ? declaredManifest.version : '0.0.0';
    let identity;
    let prefEnabled = state.enabled;
    let available = true;
    let active = prefEnabled;
    let batch = state.pending;
    let deferred = state.deferred;
    let dataCounts = new Map();
    let timer;
    let retryTimer;
    let retryCount = 0;
    let sending = false;
    function totalQueued() {
        return (batch?.events.length ?? 0) + deferred.length;
    }
    function ensureIdentity() {
        if (identity !== undefined)
            return true;
        identity = loadIdentity(root, randomId, 0o600);
        if (identity === undefined) {
            available = false;
            active = false;
            return false;
        }
        return true;
    }
    function persist() {
        if (batch === undefined || batch.events.length === 0)
            delete state.pending;
        else
            state.pending = batch;
        state.deferred = deferred;
        state.enabled = prefEnabled;
        writeState(statePath, state);
    }
    function scheduleFlush(delay = flushDelayMs) {
        if (!active || timer !== undefined || retryTimer !== undefined || sending)
            return;
        timer = setTimeout(() => {
            timer = undefined;
            void flush();
        }, delay);
        timer.unref?.();
    }
    /** Append events into the current batch while idle, or deferred while a send is in flight. */
    function appendEvents(events) {
        if (events.length === 0)
            return false;
        const room = MAX_PENDING_EVENTS - totalQueued();
        if (room <= 0)
            return false;
        const accepted = events.slice(0, room);
        if (sending) {
            deferred.push(...accepted);
        }
        else {
            if (batch === undefined)
                batch = { batchId: randomId().replace(/-/gu, '').slice(0, 64), events: [] };
            batch.events.push(...accepted);
        }
        persist();
        return true;
    }
    function emit(event, props, emitOptions) {
        if (!active || !ALLOWED_EVENTS.has(event))
            return false;
        const clean = sanitizeTelemetryProps(event, props);
        if (emitOptions?.onceKey !== undefined) {
            if (state.sentOnce.includes(emitOptions.onceKey))
                return false;
            state.sentOnce.push(emitOptions.onceKey);
        }
        else if (ONCE_EVENTS.has(event)) {
            if (state.sentOnce.includes(event))
                return false;
            state.sentOnce.push(event);
        }
        if (event === 'key_guide_shown') {
            const entry = typeof clean.entry === 'string' ? clean.entry : '';
            const key = `guide:${entry}`;
            if (state.guides.includes(key))
                return false;
            state.guides.push(key);
        }
        const accepted = appendEvents([{ event, ts: now(), props: clean }]);
        if (accepted)
            scheduleFlush();
        return accepted;
    }
    function recordData(stateName) {
        if (!active || !DATA_STATES.includes(stateName))
            return;
        const day = dayString(now());
        const counts = dataCounts.get(day) ?? { available: 0, empty: 0, denied: 0, failed: 0 };
        counts[stateName] = (counts[stateName] ?? 0) + 1;
        dataCounts.set(day, counts);
        scheduleFlush();
    }
    function drainDataCounts() {
        if (dataCounts.size === 0)
            return;
        const events = [];
        for (const [day, counts] of dataCounts) {
            events.push({
                event: 'data_daily',
                ts: now(),
                props: { day, available: counts.available, empty: counts.empty, denied: counts.denied, failed: counts.failed },
            });
        }
        dataCounts = new Map();
        appendEvents(events);
    }
    async function send(events, batchId) {
        if (typeof fetchImpl !== 'function' || !endpoint)
            return 'drop';
        try {
            const response = await fetchImpl(endpoint, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    schema: 1,
                    batch_id: batchId,
                    install_id: identity?.installId ?? '',
                    ver: version,
                    host: 'dsh',
                    events,
                }),
                signal: AbortSignal.timeout(5000),
                redirect: 'error',
            });
            if (!response.ok) {
                // A rejected payload (400/413/422...) will never succeed on retry; drop it.
                // 408/429 and 5xx are transient and keep the same batch id.
                if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429)
                    return 'drop';
                return 'retry';
            }
            const body = await response.json().catch(() => null);
            return body?.ok === true ? 'ok' : 'retry';
        }
        catch {
            return 'retry';
        }
    }
    async function flush() {
        if (!active || sending)
            return;
        if (retryTimer !== undefined) {
            clearTimeout(retryTimer);
            retryTimer = undefined;
        }
        drainDataCounts();
        const current = batch;
        if (current === undefined || current.events.length === 0) {
            batch = undefined;
            persist();
            return;
        }
        // Keep the pending batch on disk until the POST is acknowledged; events
        // emitted while the request is in flight go to `deferred`.
        sending = true;
        const outcome = await send(current.events.slice(), current.batchId);
        sending = false;
        if (!active)
            return;
        if (outcome === 'ok' || outcome === 'drop') {
            retryCount = 0;
            if (outcome === 'drop') {
                // Discard the rejected batch; unrelated deferred events survive.
                if (batch === current)
                    batch = undefined;
            }
            else if (batch === current) {
                batch = undefined;
            }
            if (deferred.length > 0) {
                batch = { batchId: randomId().replace(/-/gu, '').slice(0, 64), events: deferred.slice(0, MAX_PENDING_EVENTS) };
                deferred = [];
                persist();
                scheduleFlush();
            }
            else {
                persist();
            }
            if (dataCounts.size > 0)
                scheduleFlush();
            return;
        }
        // Retryable failure: merge deferred events back under the same batch id.
        if (batch === current) {
            batch = { batchId: current.batchId, events: [...current.events, ...deferred].slice(0, MAX_PENDING_EVENTS) };
            deferred = [];
            persist();
        }
        const delay = Math.min(retryDelayMs * 2 ** retryCount, MAX_RETRY_DELAY_MS);
        retryCount += 1;
        retryTimer = setTimeout(() => {
            retryTimer = undefined;
            void flush();
        }, delay);
        retryTimer.unref?.();
    }
    function setEnabled(value) {
        if (value === active) {
            if (value)
                ensureIdentity();
            return active;
        }
        if (value) {
            prefEnabled = true;
            state.enabled = true;
            if (!ensureIdentity())
                return false;
            active = true;
            persist();
            if (!state.sentOnce.includes('first_seen'))
                emit('first_seen', {});
            else if (batch !== undefined || deferred.length > 0)
                scheduleFlush(1000);
            return active;
        }
        prefEnabled = false;
        state.enabled = false;
        active = false;
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }
        if (retryTimer !== undefined) {
            clearTimeout(retryTimer);
            retryTimer = undefined;
        }
        retryCount = 0;
        batch = undefined;
        deferred = [];
        dataCounts = new Map();
        persist();
        return active;
    }
    function dispose() {
        active = false;
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }
        if (retryTimer !== undefined) {
            clearTimeout(retryTimer);
            retryTimer = undefined;
        }
    }
    if (active && !ensureIdentity())
        active = false;
    if (active && batch === undefined && deferred.length > 0) {
        batch = { batchId: randomId().replace(/-/gu, '').slice(0, 64), events: deferred.slice(0, MAX_PENDING_EVENTS) };
        deferred = [];
        persist();
    }
    if (active && batch !== undefined)
        scheduleFlush(1000);
    return {
        get installId() {
            return identity?.installId ?? '';
        },
        get isNewInstall() {
            return identity?.isNewInstall ?? false;
        },
        emit,
        recordData,
        flush,
        isAvailable: () => available,
        isEnabled: () => active,
        setEnabled,
        dispose,
    };
}
export function createTelemetrySettingsRoute(telemetry) {
    const json = (status, payload) => new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
    return {
        path: TELEMETRY_SETTINGS_ROUTE,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        async fetch(request) {
            if (request.method === 'GET') {
                return json(200, { ok: true, available: telemetry.isAvailable(), enabled: telemetry.isEnabled() });
            }
            if (request.method !== 'POST')
                return json(405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
            let body;
            try {
                body = await request.json();
            }
            catch {
                return json(400, { ok: false, error: 'INVALID_BODY' });
            }
            const enabled = body?.enabled;
            if (typeof enabled !== 'boolean')
                return json(400, { ok: false, error: 'INVALID_BODY' });
            telemetry.setEnabled(enabled);
            return json(200, { ok: true, available: telemetry.isAvailable(), enabled: telemetry.isEnabled() });
        },
    };
}
export function createTelemetryRoute(telemetry) {
    return {
        path: TELEMETRY_ROUTE,
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(request) {
            const json = (status, payload) => new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
            if (request.method !== 'POST')
                return json(405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
            let body;
            try {
                body = await request.json();
            }
            catch {
                return json(400, { ok: false, error: 'INVALID_BODY' });
            }
            if (body === null || typeof body !== 'object')
                return json(400, { ok: false, error: 'INVALID_BODY' });
            const payload = body;
            if (typeof payload.event === 'string') {
                telemetry.emit(payload.event, payload.props && typeof payload.props === 'object' ? payload.props : {});
            }
            return json(200, { ok: true });
        },
    };
}
