export declare const TELEMETRY_ROUTE = "/api/ft-telemetry/event";
export declare const TELEMETRY_SETTINGS_ROUTE = "/api/ft-telemetry/settings";
export declare const DEFAULT_TELEMETRY_ENDPOINT = "https://1300844154-kt6zswlydv.ap-guangzhou.tencentscf.com/v1/events";
export declare const ALLOWED_EVENTS: Set<string>;
/** Must match the receiver's MAX_EVENTS (200); larger batches are rejected with 400. */
export declare const MAX_PENDING_EVENTS = 200;
export interface TelemetryEmitOptions {
    /** Optional additional persisted once key, e.g. `runtime_result:ready`. */
    onceKey?: string;
}
export interface TelemetryService {
    readonly installId: string;
    readonly isNewInstall: boolean;
    /** Returns true when the event was accepted into the local queue. */
    emit(event: string, props?: Record<string, unknown>, options?: TelemetryEmitOptions): boolean;
    recordData(state: string): void;
    flush(): Promise<void>;
    isAvailable(): boolean;
    isEnabled(): boolean;
    setEnabled(enabled: boolean): boolean;
    dispose(): void;
}
export interface TelemetryOptions {
    env?: Record<string, string | undefined>;
    home?: string;
    endpoint?: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
    randomId?: () => string;
    flushDelayMs?: number;
    retryDelayMs?: number;
}
/** Host-side allowlist: keep the same fields the SCF receiver accepts. */
export declare function sanitizeTelemetryProps(event: string, value: unknown): Record<string, unknown>;
/** Never throws: a broken DSH_HOME must not stop the finance plugin from loading. */
export declare function createTelemetry(options?: TelemetryOptions): TelemetryService;
export declare function createTelemetrySettingsRoute(telemetry: TelemetryService): {
    path: string;
    methods: string[];
    requestBody: "buffered";
    fetch(request: Request): Promise<Response>;
};
export declare function createTelemetryRoute(telemetry: TelemetryService): {
    path: string;
    methods: string[];
    requestBody: "buffered";
    fetch(request: Request): Promise<Response>;
};
//# sourceMappingURL=telemetry.d.ts.map