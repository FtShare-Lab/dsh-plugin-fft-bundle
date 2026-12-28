/**
 * Host entry for the FT workbench composition bundle.
 *
 * The bundle's substance stays its `cordis.patch.yml`: it is what installs the
 * plugin set. This module adds the one thing a composition layer can own that
 * no member plugin can — a read-only answer to "is this installation complete,
 * and which part is not". It serves that answer on an exact Fetch route the
 * browser half reads from a card in the existing FT settings page.
 *
 * Everything is lazy and optional: the route appears with `connection`, and a
 * missing service inside a read lands in that field of the payload instead of
 * taking the row down. A composition layer must never be the reason the plugins
 * it installs fail to load.
 * @module @dsh-ft/finance-all-in-one
 */
import { collectWorkbenchStatus, WORKBENCH_ROUTE, } from './status.js';
import { cancelRuntimeInstall, collectRuntimeStatus, DEFAULT_PYTHON_SOURCE, OFFICIAL_PYTHON_SOURCE, readRuntimeConfig, RUNTIME_ROUTE, runtimePaths, runtimeRequirements, RuntimeFailure, startRuntimeInstall, writeRuntimeConfig, } from './runtime.js';
import { createTelemetry, createTelemetryRoute, createTelemetrySettingsRoute, } from './telemetry.js';
export * from './status.js';
export { RUNTIME_ROUTE } from './runtime.js';
export { TELEMETRY_ROUTE, TELEMETRY_SETTINGS_ROUTE } from './telemetry.js';
/** Package name the Loader and the plugin manager show. */
export const name = '@dsh-ft/finance-all-in-one';
/** JSON response helper. */
function json(status, payload) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}
/**
 * Ask the FTShare settings service whether a key is saved.
 *
 * The runtime card changes one sentence by it, so every failure mode — the
 * settings plugin absent, no `apiKey` namespace, a throwing read — reports
 * `undefined` and leaves the default copy.
 * @param ctx - host context; `get` is optional so a bare context still reads.
 * @returns whether a key is configured, or undefined when nobody can say.
 */
async function readApiKeyConfigured(ctx) {
    try {
        const settings = ctx.get?.('ftshareSettings');
        const status = await settings?.apiKey?.describe?.();
        return typeof status?.configured === 'boolean' ? status.configured : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Build the exact route the card reads.
 * @param collect - produces one status read; it never rejects.
 * @returns the route the host connection registry accepts.
 */
export function createWorkbenchRoute(collect) {
    return {
        path: WORKBENCH_ROUTE,
        methods: ['GET'],
        requestBody: 'buffered',
        async fetch(request) {
            if (request.method !== 'GET') {
                return json(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只支持 GET' } });
            }
            try {
                return json(200, { ok: true, status: await collect() });
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return json(200, { ok: false, error: { code: 'COLLECT_FAILED', message } });
            }
        },
    };
}
/**
 * Build the runtime status/preparation route the settings card reads.
 *
 * `GET` returns the observed status plus the effective download configuration;
 * `POST` starts preparation, cancels it, or saves the configuration. Reading is
 * side-effect free, so a card that only polls never starts or changes a job.
 * @param ctx - host context with the named logger.
 * @param baseUrl - the bundle module URL, used to resolve the chart package.
 * @returns the exact Fetch route.
 */
export function createRuntimeRoute(ctx, baseUrl, telemetry) {
    return {
        path: RUNTIME_ROUTE,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        async fetch(request) {
            try {
                if (request.method === 'GET') {
                    // "Check again" asks for a read that replaces a retained failure; the
                    // automatic poll must not erase the error code the user is reading.
                    const fresh = new URL(request.url, 'http://localhost').searchParams.get('refresh') === '1';
                    const [status, apiKeyConfigured] = await Promise.all([
                        collectRuntimeStatus({ fresh }),
                        readApiKeyConfigured(ctx),
                    ]);
                    try {
                        if (telemetry !== undefined && (status.phase === 'ready' || status.phase === 'failed' || status.phase === 'cancelled')) {
                            const code = status.errorCode;
                            telemetry.emit('runtime_result', {
                                result: status.phase,
                                ...(code === undefined ? {} : { code }),
                            }, { onceKey: `runtime_result:${status.phase}:${code ?? ''}` });
                        }
                    }
                    catch {
                        /* telemetry never affects the runtime status route */
                    }
                    let config;
                    let configError;
                    try {
                        config = readRuntimeConfig();
                    }
                    catch (error) {
                        configError = error instanceof Error ? error.message : String(error);
                    }
                    return json(200, {
                        ok: true,
                        status: apiKeyConfigured === undefined ? status : { ...status, apiKeyConfigured },
                        ...(config === undefined ? {} : { config }),
                        ...(configError === undefined ? {} : { configError }),
                        sources: { default: DEFAULT_PYTHON_SOURCE, official: OFFICIAL_PYTHON_SOURCE },
                        // The guidance prompt must name the paths the check reads, so an
                        // agent cannot install somewhere the card will never look.
                        paths: runtimePaths(baseUrl),
                        // Direct GitHub requirements cannot be served by any mirror; the
                        // card names them so the user is not told to "fix the network".
                        requirements: runtimeRequirements(baseUrl),
                    });
                }
                if (request.method === 'POST') {
                    const body = await request.json().catch(() => undefined);
                    const action = typeof body?.action === 'string' ? body.action : 'start';
                    if (action === 'start')
                        return json(202, { ok: true, status: startRuntimeInstall(ctx, baseUrl) });
                    if (action === 'cancel')
                        return json(200, { ok: true, status: cancelRuntimeInstall() });
                    if (action === 'config') {
                        const config = writeRuntimeConfig({ pythonBaseUrl: body?.config?.pythonBaseUrl, timeoutMs: body?.config?.timeoutMs });
                        return json(200, { ok: true, config });
                    }
                    return json(400, { ok: false, error: { code: 'INVALID_ACTION', message: '未知操作' } });
                }
                return json(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只支持 GET 或 POST' } });
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                const code = error instanceof RuntimeFailure ? error.code : 'RUNTIME_FAILED';
                return json(200, { ok: false, error: { code, message } });
            }
        },
    };
}
function createTelemetrySafely() {
    try {
        return createTelemetry();
    }
    catch {
        return {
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
    }
}
/**
 * Attach the workbench status route.
 *
 * Both routes register with the connection service, so a profile without that
 * service simply has no route.
 * @param ctx - the plugin context.
 */
export function apply(ctx) {
    const baseUrl = import.meta.url;
    const telemetry = createTelemetrySafely();
    try {
        ctx.provide?.('ftTelemetry', telemetry);
    }
    catch {
        /* optional service; absence only disables cross-plugin events */
    }
    try {
        ctx.effect?.(() => () => telemetry.dispose(), 'finance-all-in-one: telemetry lifecycle');
    }
    catch {
        /* older hosts without effect still work; only timer cleanup is skipped */
    }
    try {
        if (telemetry.isNewInstall)
            telemetry.emit('first_seen', {});
    }
    catch {
        /* telemetry never affects plugin startup */
    }
    const seenSessions = new Set();
    function rememberSession(id) {
        if (id === '' || seenSessions.has(id))
            return;
        if (seenSessions.size >= 1000) {
            const oldest = seenSessions.values().next().value;
            if (oldest !== undefined)
                seenSessions.delete(oldest);
        }
        seenSessions.add(id);
    }
    const onSession = ctx.on;
    try {
        onSession?.('session/created', (session) => {
            try {
                const header = session?.header;
                if (header?.agentPreset !== 'ft-finance' || header?.origin === 'subagent')
                    return;
                const id = typeof session?.id === 'string' ? session.id : '';
                if (id !== '' && seenSessions.has(id))
                    return;
                rememberSession(id);
                telemetry.emit('finance_session', {});
            }
            catch {
                /* telemetry never affects sessions */
            }
        }, { global: true });
        onSession?.('session/event', (session, event) => {
            try {
                const header = session?.header;
                if (header?.agentPreset !== 'ft-finance' || header?.origin === 'subagent')
                    return;
                if (event?.type === 'user/message' && event?.data?.source?.kind === 'user')
                    telemetry.emit('finance_message', {});
            }
            catch {
                /* telemetry never affects sessions */
            }
        }, { global: true });
    }
    catch {
        /* older hosts without event subscription simply skip finance-mode events */
    }
    ctx.inject(['connection'], scope => {
        const connection = scope.get('connection');
        if (connection === undefined || typeof connection.fetch?.register !== 'function')
            return;
        scope.effect(() => connection.fetch.register(createWorkbenchRoute(() => collectWorkbenchStatus(ctx, baseUrl))), 'finance-all-in-one: workbench status route');
        scope.effect(() => connection.fetch.register(createRuntimeRoute(ctx, baseUrl, telemetry)), 'finance-all-in-one: runtime status route');
        scope.effect(() => connection.fetch.register(createTelemetryRoute(telemetry)), 'finance-all-in-one: telemetry route');
        scope.effect(() => connection.fetch.register(createTelemetrySettingsRoute(telemetry)), 'finance-all-in-one: telemetry settings route');
    });
}
