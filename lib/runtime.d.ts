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
/** Exact Fetch route the browser card reads and controls. */
export declare const RUNTIME_ROUTE = "/api/ft-runtime";
/** Pinned python-build-standalone release; exported so tooling can name the asset. */
export declare const PYTHON_RELEASE = "20261210";
/** Pinned CPython package inside that release. */
export declare const PYTHON_PACKAGE = "3.12.16";
/** Download source used unless settings or the environment name another. */
export declare const DEFAULT_PYTHON_SOURCE = "https://registry.npmmirror.com/-/binary/python-build-standalone";
/** Astral's own mirror of the same release assets. */
export declare const OFFICIAL_PYTHON_SOURCE = "https://releases.astral.sh/github/python-build-standalone/releases/download";
/**
 * Pinned release assets. A hash here is the only trust anchor for a downloaded
 * archive, so all three fields move together when the pin is bumped.
 */
export declare const PYTHON_ASSETS: Readonly<Record<string, {
    readonly target: string;
    readonly sha256: string;
}>>;
type RuntimePhase = 'missing' | 'installing' | 'ready' | 'failed' | 'cancelled';
/** One read of the runtime card's state. */
export interface RuntimeStatus {
    phase: RuntimePhase;
    step: number;
    totalSteps: number;
    message: string;
    runId?: string;
    errorCode?: string;
    /** One actionable line shown under the error code, never a stack trace. */
    errorHint?: string;
    updatedAt: string;
    python?: {
        version: string;
        path: string;
    };
    venv?: {
        path: string;
    };
    deps?: {
        count?: number;
        talib?: string;
    };
    /** Short current sub-operation shown under the single status line. */
    detail?: string;
    /** Optional 0..1 progress when the current download reports a total. */
    progress?: number;
    /** Bytes received for the current download, when one is running. */
    received?: number;
    /** Total bytes for the current download, when the server reports it. */
    total?: number;
    /** Instantaneous transfer rate in bytes per second. */
    rate?: number;
}
/** One resolved configuration: what is used, and where the value came from. */
export interface RuntimeConfigView {
    pythonBaseUrl: string;
    timeoutMs: number;
    source: 'settings' | 'environment' | 'default';
}
/** Host logger surface; cordis supplies the named logger. */
interface LoggerLike {
    info(message: string, fields?: Record<string, unknown>): void;
    warn(message: string, fields?: Record<string, unknown>): void;
    error(message: string, fields?: Record<string, unknown>): void;
}
/** Host context slice this module reads. */
export interface RuntimeContext {
    logger?: (() => LoggerLike) | LoggerLike;
}
/** A failure that maps to exactly one code and one next step on the card. */
export declare class RuntimeFailure extends Error {
    readonly code: string;
    readonly hint?: string | undefined;
    constructor(code: string, message: string, hint?: string | undefined);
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
export declare function readRuntimeConfig(env?: NodeJS.ProcessEnv): RuntimeConfigView;
/**
 * Persist a settings patch and return the effective configuration.
 *
 * Only fields the caller names are written, so a future field keeps its
 * default instead of being frozen at today's value.
 * @param patch - candidate values from the settings card.
 * @returns the configuration that now applies.
 */
export declare function writeRuntimeConfig(patch: {
    pythonBaseUrl?: unknown;
    timeoutMs?: unknown;
}): RuntimeConfigView;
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
export declare function downloadFile(url: string, destination: string, options: {
    signal: AbortSignal;
    onProgress?: (received: number, total: number | undefined, rate: number | undefined) => void;
}): Promise<void>;
/** Paths the card and the guidance prompt must agree on. */
export declare function runtimePaths(baseUrl: string): {
    cacheDir: string;
    venv: string;
    packageRoot?: string;
    hostPid: string;
    logsDir: string;
    servicesDir: string;
    runtimeDir: string;
    backendStatusPath: string;
    backendLogPath: string;
    bootstrapLog: string;
};
/**
 * Requirements the chart package pulls straight from GitHub.
 *
 * A `name @ https://github.com/...` line bypasses every package index, so no
 * mirror can serve it and `--isolated` cannot rewrite it. Naming these turns
 * "still installing dependencies" from an endless step into a stated fact.
 * @param baseUrl - the bundle module URL, used to resolve the chart package.
 * @returns the direct GitHub requirements, in file order.
 */
export declare function runtimeRequirements(baseUrl: string): {
    github: string[];
};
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
export declare function collectRuntimeStatus(options?: {
    fresh?: boolean;
}): Promise<RuntimeStatus>;
/**
 * Cancel the live preparation job.
 *
 * Cancelling aborts the download and the bootstrap child; the partial file
 * stays on disk so the next attempt resumes instead of restarting.
 * @returns the status the card should now render.
 */
export declare function cancelRuntimeInstall(): RuntimeStatus;
/**
 * Start one preparation job; a repeated call joins the live job.
 * @param ctx - host context with the named logger.
 * @param baseUrl - the bundle module URL, used to resolve the chart package.
 * @returns the status to render immediately.
 */
export declare function startRuntimeInstall(ctx: RuntimeContext, baseUrl: string): RuntimeStatus;
export {};
//# sourceMappingURL=runtime.d.ts.map