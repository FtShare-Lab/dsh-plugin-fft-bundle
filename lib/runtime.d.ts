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
/** Exact Fetch route the browser card reads and starts. */
export declare const RUNTIME_ROUTE = "/api/ft-runtime";
type RuntimePhase = 'missing' | 'installing' | 'starting' | 'ready' | 'failed';
/** One read of the runtime card's state. */
export interface RuntimeStatus {
    phase: RuntimePhase;
    step: number;
    totalSteps: number;
    message: string;
    runId?: string;
    errorCode?: string;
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
    service?: {
        status: string;
        address?: string;
        checkedAt?: string;
    };
    /** Short current sub-operation shown under the single status line. */
    detail?: string;
    /** Optional 0..1 progress when the current download reports a total. */
    progress?: number;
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
/** Read a cached observation; the browser may poll roughly once a second. */
export declare function collectRuntimeStatus(): Promise<RuntimeStatus>;
/** Start one preparation job; repeated POSTs join the live job. */
export declare function startRuntimeInstall(ctx: RuntimeContext, baseUrl: string): RuntimeStatus;
export {};
//# sourceMappingURL=runtime.d.ts.map