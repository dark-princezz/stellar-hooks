/**
 * @file endpointSelection.ts
 * @description Measures the health and latency of Horizon and Soroban RPC
 * endpoints and picks the fastest healthy one.
 * @package stellar-hooks
 * @license MIT
 */

export type EndpointKind = "horizon" | "sorobanRpc";

export interface EndpointHealth {
  url: string;
  /** False when the endpoint failed, timed out, is stalled or serves another network. */
  healthy: boolean;
  /** Round-trip time in milliseconds, or `Infinity` if the check failed. */
  latency: number;
  /** Latest ledger the endpoint knows about, or `null` if it did not report one. */
  ledger: number | null;
  /** Why the endpoint is unhealthy, or `null`. */
  error: string | null;
  checkedAt: Date;
}

export interface EndpointSelectionOptions {
  /** Milliseconds between checks. `0` checks only on mount. @default 30000 */
  checkInterval?: number;
  /** Milliseconds before a check counts as failed. @default 5000 */
  timeout?: number;
  /** Ledgers an endpoint may trail the most up-to-date one before it counts as stalled. @default 12 */
  maxLedgerLag?: number;
  /**
   * How many milliseconds faster another endpoint must be to replace a healthy one.
   * Stops the app from switching back and forth between similar endpoints. @default 50
   */
  switchThreshold?: number;
}

export const DEFAULT_ENDPOINT_SELECTION: Required<EndpointSelectionOptions> = {
  checkInterval: 30_000,
  timeout: 5_000,
  maxLedgerLag: 12,
  switchThreshold: 50,
};

interface Probe {
  ledger: number | null;
  networkPassphrase: string | null;
  latency: number;
}

async function fetchJson(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

async function callRpc(
  url: string,
  method: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const body = await fetchJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method }),
    signal,
  });
  if (body.error) {
    const { message } = body.error as { message?: string };
    throw new Error(message ?? `${method} failed`);
  }
  return (body.result ?? {}) as Record<string, unknown>;
}

const asNumber = (value: unknown) => (typeof value === "number" ? value : null);
const asString = (value: unknown) => (typeof value === "string" ? value : null);

async function probeHorizon(url: string, signal: AbortSignal): Promise<Probe> {
  const start = performance.now();
  const root = await fetchJson(url, { signal });
  return {
    latency: performance.now() - start,
    ledger: asNumber(root.history_latest_ledger),
    networkPassphrase: asString(root.network_passphrase),
  };
}

async function probeSorobanRpc(url: string, signal: AbortSignal): Promise<Probe> {
  const start = performance.now();
  const health = callRpc(url, "getHealth", signal).then((result) => {
    if (result.status !== "healthy") throw new Error(`Status is ${String(result.status)}`);
    return { latency: performance.now() - start, ledger: asNumber(result.latestLedger) };
  });
  const [result, network] = await Promise.all([health, callRpc(url, "getNetwork", signal)]);
  return { ...result, networkPassphrase: asString(network.passphrase) };
}

/** Check one endpoint. Never rejects: failures are reported as unhealthy. */
export async function checkEndpoint(
  kind: EndpointKind,
  url: string,
  { networkPassphrase, timeout }: { networkPassphrase?: string; timeout: number },
): Promise<EndpointHealth> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timed out after ${timeout} ms`));
      controller.abort();
    }, timeout);
  });

  try {
    const probe = kind === "horizon" ? probeHorizon : probeSorobanRpc;
    const result = await Promise.race([probe(url, controller.signal), timedOut]);
    // Signing for one network and submitting to another must never happen silently.
    if (networkPassphrase && result.networkPassphrase !== networkPassphrase) {
      throw new Error(`Serves a different network: ${result.networkPassphrase ?? "unknown"}`);
    }
    return {
      url,
      healthy: true,
      latency: result.latency,
      ledger: result.ledger,
      error: null,
      checkedAt: new Date(),
    };
  } catch (err) {
    return {
      url,
      healthy: false,
      latency: Infinity,
      ledger: null,
      error: err instanceof Error ? err.message : String(err),
      checkedAt: new Date(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mark endpoints that trail the others as stalled, then sort: healthy before
 * unhealthy, fastest first.
 */
export function rankEndpoints(endpoints: EndpointHealth[], maxLedgerLag: number): EndpointHealth[] {
  const newest = Math.max(0, ...endpoints.filter((e) => e.healthy).map((e) => e.ledger ?? 0));
  return endpoints
    .map((endpoint) => {
      const lag = endpoint.ledger === null ? 0 : newest - endpoint.ledger;
      return endpoint.healthy && lag > maxLedgerLag
        ? { ...endpoint, healthy: false, error: `Stalled: ${lag} ledgers behind` }
        : endpoint;
    })
    .sort((a, b) => {
      if (a.healthy !== b.healthy) return a.healthy ? -1 : 1;
      return a.latency === b.latency ? 0 : a.latency - b.latency;
    });
}

/** Pick the endpoint to use from a ranked list. */
export function selectEndpoint(
  ranked: EndpointHealth[],
  currentUrl: string,
  switchThreshold: number,
): string {
  const fastest = ranked[0];
  // With nothing healthy, switching would not help.
  if (!fastest?.healthy) return currentUrl;
  const current = ranked.find((endpoint) => endpoint.url === currentUrl);
  if (current?.healthy && current.latency - fastest.latency < switchThreshold) return currentUrl;
  return fastest.url;
}
