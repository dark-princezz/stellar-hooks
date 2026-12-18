/**
 * @file endpoints.ts
 * @description Ordered Horizon / Soroban RPC endpoint resolution and failover.
 *   Networks may declare an ordered list of fallback endpoints per endpoint
 *   kind; requests advance to the next endpoint on failure or timeout, and
 *   failed endpoints are temporarily avoided for a cooldown window (#1330).
 * @package stellar-hooks
 * @license MIT
 */

/** Endpoint kinds that support ordered fallback lists. */
export type EndpointKind = "horizon" | "sorobanRpc";

/** Minimal network config shape consumed by the endpoint resolvers. */
export interface EndpointConfigSource {
  horizonUrl: string;
  sorobanRpcUrl: string;
  horizonFallbackUrls?: readonly string[] | undefined;
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
}

/**
 * Resolve the ordered endpoint list for a network and endpoint kind.
 *
 * The primary URL always comes first, followed by the configured fallbacks in
 * order. Duplicates and empty entries are dropped so callers can iterate the
 * result without extra guards. When no fallbacks are configured the list
 * contains exactly the primary endpoint.
 *
 * @example
 * ```ts
 * resolveEndpointList(NETWORK_CONFIGS.testnet, "horizon");
 * // ["https://horizon-testnet.stellar.org"]
 * ```
 */
export function resolveEndpointList(
  config: EndpointConfigSource,
  kind: EndpointKind,
): string[] {
  const primary = kind === "horizon" ? config.horizonUrl : config.sorobanRpcUrl;
  const fallbacks =
    kind === "horizon" ? config.horizonFallbackUrls : config.sorobanRpcFallbackUrls;

  const ordered: string[] = [];
  for (const url of [primary, ...(fallbacks ?? [])]) {
    const trimmed = typeof url === "string" ? url.trim() : "";
    if (trimmed && !ordered.includes(trimmed)) ordered.push(trimmed);
  }
  return ordered;
}

/** A recorded endpoint failure used for cooldown tracking and introspection. */
export interface EndpointFailure {
  /** Endpoint URL that failed. */
  endpoint: string;
  /** Epoch timestamp (ms) at which the failure was recorded. */
  failedAt: number;
  /** Cooldown expiry (ms epoch) — the endpoint is avoided until then. */
  cooldownUntil: number;
  /** Error message describing the failure, when available. */
  message: string;
}

export interface EndpointPoolOptions {
  /** Ordered endpoint list (primary first). */
  endpoints: readonly string[];
  /**
   * How long a failed endpoint is avoided before it is retried.
   * Default: 30000 ms.
   */
  cooldownMs?: number;
  /** Clock override, mainly for tests. Default: `Date.now`. */
  now?: () => number;
}

export interface EndpointPool {
  /** The full ordered endpoint list backing this pool. */
  endpoints(): string[];
  /** Ordered endpoints currently outside their cooldown window. */
  available(): string[];
  /**
   * Preferred endpoint to try next: the first available endpoint in order, or
   * `null` when every endpoint is cooling down.
   */
  next(): string | null;
  /** Clear any failure state recorded for an endpoint. */
  reportSuccess(endpoint: string): void;
  /** Record a failure and start (or restart) that endpoint's cooldown. */
  reportFailure(endpoint: string, error?: unknown): void;
  /** Milliseconds remaining in this endpoint's cooldown, or 0 when none. */
  cooldownRemaining(endpoint: string): number;
  /** Recorded failures for introspection and devtools. */
  failures(): EndpointFailure[];
  /** Clear all failure state. */
  reset(): void;
}

/**
 * Tracks temporary failures across an ordered endpoint list so callers can
 * prefer healthy endpoints and retry cooled-down ones later.
 *
 * @example
 * ```ts
 * const pool = createEndpointPool({ endpoints: ["https://a", "https://b"] });
 * pool.next(); // "https://a"
 * pool.reportFailure("https://a", new Error("timeout"));
 * pool.next(); // "https://b"
 * ```
 */
export function createEndpointPool(options: EndpointPoolOptions): EndpointPool {
  const { endpoints, cooldownMs = 30_000, now = Date.now } = options;
  const failures = new Map<string, EndpointFailure>();

  const cooldownRemaining = (endpoint: string): number => {
    const failure = failures.get(endpoint);
    if (!failure) return 0;
    return Math.max(0, failure.cooldownUntil - now());
  };

  return {
    endpoints: () => [...endpoints],
    available: () => [...endpoints].filter((endpoint) => cooldownRemaining(endpoint) === 0),
    next: () => [...endpoints].find((endpoint) => cooldownRemaining(endpoint) === 0) ?? null,
    reportSuccess: (endpoint: string) => {
      failures.delete(endpoint);
    },
    reportFailure: (endpoint: string, error?: unknown) => {
      const at = now();
      failures.set(endpoint, {
        endpoint,
        failedAt: at,
        cooldownUntil: at + cooldownMs,
        message: error instanceof Error ? error.message : String(error ?? "unknown error"),
      });
    },
    cooldownRemaining,
    failures: () => [...failures.values()],
    reset: () => {
      failures.clear();
    },
  };
}

const endpointPools = new Map<string, EndpointPool>();

/**
 * Pool cache key derived from the endpoint kind and the full ordered list, so
 * config changes (network switches, fallback edits) naturally produce a fresh
 * pool while unchanged configs reuse the existing failure history.
 */
export function endpointPoolKey(kind: EndpointKind, endpoints: readonly string[]): string {
  return `${kind}:${endpoints.join("|")}`;
}

/**
 * Get (or create) the shared failover pool for an endpoint kind and ordered
 * endpoint list. Hooks use this so failure history survives re-renders.
 */
export function getOrCreateEndpointPool(
  kind: EndpointKind,
  endpoints: readonly string[],
  cooldownMs?: number,
): EndpointPool {
  const key = endpointPoolKey(kind, endpoints);
  const existing = endpointPools.get(key);
  if (existing) return existing;
  const pool = createEndpointPool({
    endpoints,
    ...(cooldownMs !== undefined && { cooldownMs }),
  });
  endpointPools.set(key, pool);
  return pool;
}

/** Forget every cached endpoint pool. Useful for tests and network switches. */
export function clearEndpointPools(): void {
  endpointPools.clear();
}

function createTimeoutError(endpoint: string, timeoutMs: number): Error {
  const error = new Error(`Endpoint timed out after ${timeoutMs}ms: ${endpoint}`);
  error.name = "EndpointTimeoutError";
  return error;
}

export interface WithEndpointFailoverOptions<T> {
  /** Ordered endpoint list (primary first). */
  endpoints: readonly string[];
  /**
   * Perform the request against a single endpoint. Receives the endpoint URL
   * and an abort signal tied to the per-endpoint timeout.
   */
  attempt: (endpoint: string, signal: AbortSignal) => Promise<T>;
  /** Per-endpoint timeout in milliseconds. Default: 10000. */
  timeoutMs?: number;
  /** Cooldown applied to endpoints that fail. Default: 30000. */
  cooldownMs?: number;
  /** Pool whose failure state should be read and updated. */
  pool?: EndpointPool;
  /** Caller-scoped abort signal; aborting rejects immediately. */
  signal?: AbortSignal | undefined;
  /** Optional observer invoked for each endpoint failure. */
  onEndpointFailure?: (endpoint: string, error: unknown) => void;
}

/**
 * Run `attempt` against the ordered endpoint list, advancing to the next
 * endpoint whenever the current one rejects or exceeds `timeoutMs`.
 *
 * Endpoints inside their cooldown window are skipped. Failures (including
 * timeouts) are recorded on the pool so subsequent calls keep avoiding the
 * unhealthy endpoint until its cooldown expires. Resolves with the first
 * successful result; rejects with the last error once every endpoint failed.
 *
 * @example
 * ```ts
 * const feeStats = await withEndpointFailover({
 *   endpoints: resolveEndpointList(config, "horizon"),
 *   attempt: (endpoint, signal) =>
 *     fetch(`${endpoint}/fee_stats`, { signal }).then((r) => r.json()),
 * });
 * ```
 */
export async function withEndpointFailover<T>(
  options: WithEndpointFailoverOptions<T>,
): Promise<T> {
  const {
    endpoints,
    attempt,
    timeoutMs = 10_000,
    cooldownMs,
    pool,
    signal,
    onEndpointFailure,
  } = options;

  const ordered = pool ? pool.available() : [...endpoints];
  const candidates = ordered.length > 0 ? ordered : [...endpoints];
  const activePool =
    pool ??
    (cooldownMs !== undefined
      ? createEndpointPool({ endpoints, cooldownMs })
      : undefined);

  let lastError: unknown = new Error("No endpoints configured.");
  for (const endpoint of candidates) {
    if (signal?.aborted) {
      const abortError = new Error("The operation was aborted.");
      abortError.name = "AbortError";
      throw abortError;
    }

    const controller = new AbortController();
    const callerAbort = () => controller.abort();
    signal?.addEventListener("abort", callerAbort, { once: true });
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutTimer = setTimeout(() => {
        controller.abort();
        reject(createTimeoutError(endpoint, timeoutMs));
      }, timeoutMs);
    });

    try {
      const result = await Promise.race([
        attempt(endpoint, controller.signal),
        timeoutPromise,
      ]);
      activePool?.reportSuccess(endpoint);
      return result;
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      lastError = isAbort && !signal?.aborted
        ? createTimeoutError(endpoint, timeoutMs)
        : error;
      activePool?.reportFailure(endpoint, lastError);
      onEndpointFailure?.(endpoint, lastError);
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      signal?.removeEventListener("abort", callerAbort);
    }
  }

  if (signal?.aborted) {
    const abortError = new Error("The operation was aborted.");
    abortError.name = "AbortError";
    throw abortError;
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`All endpoints failed: ${String(lastError)}`);
}
