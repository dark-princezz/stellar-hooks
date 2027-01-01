/**
 * @file serverFactory.ts
 * @description Create Soroban RPC / Horizon server instances whose requests
 * carry the custom headers configured for that endpoint.
 * @package stellar-hooks
 * @license MIT
 *
 * Why not pass `{ headers }` to the SDK constructors?
 * In `@stellar/stellar-sdk` v13, `new rpc.Server(url, { headers })` and
 * `new Horizon.Server(url, { headers })` register a *global* request
 * interceptor on the SDK's shared HTTP client that is never removed. That
 * would (a) send one provider's API key to every other RPC/Horizon URL the app
 * talks to, and (b) add another interceptor on each construction, so rotated
 * tokens are shadowed by stale ones. Hooks construct servers often, so we
 * instead install exactly one interceptor per SDK client and attach headers
 * only to requests whose URL belongs to a registered endpoint.
 */

import { Horizon } from "@stellar/stellar-sdk";
import * as rpc from "@stellar/stellar-sdk/rpc";
import {
  DEFAULT_RPC_HEADERS,
  mergeRpcHeaders,
  redactHeaders,
  resolveRpcHeaders,
  type RpcHeaders,
} from "./rpcHeaders";
import { logger } from "./logger";
import {
  SPAN_NAMES,
  endSpanError,
  endSpanOk,
  safeRequestOrigin,
  safeRpcMethod,
  startSpan,
  type SpanAttributes,
  type TracingSpan,
} from "./tracing";

/** The slice of a network config needed to build a Soroban RPC server. */
export interface RpcServerConfig {
  sorobanRpcUrl: string;
  rpcHeaders?: RpcHeaders | undefined;
}

/** The slice of a network config needed to build a Horizon server. */
export interface HorizonServerConfig {
  horizonUrl: string;
  horizonHeaders?: RpcHeaders | undefined;
}

/** Extra SDK options. `headers` is managed here and cannot be passed. */
export type RpcServerExtraOptions = Omit<rpc.Server.Options, "headers">;
export type HorizonServerExtraOptions = Omit<Horizon.Server.Options, "headers">;

/** Which SDK HTTP client an endpoint belongs to. */
export type EndpointKind = "rpc" | "horizon";

/** Minimal shape of the SDK HTTP client's request interceptor API. */
interface InterceptableClient {
  interceptors: {
    request: { use: (fulfilled: (config: InterceptedRequest) => InterceptedRequest) => number };
    response?: {
      use: (
        fulfilled: (response: InterceptedResponse) => InterceptedResponse,
        rejected?: (error: unknown) => Promise<never> | never,
      ) => number;
    };
  };
}

interface InterceptedRequest {
  url?: string;
  baseURL?: string;
  method?: string;
  headers?: unknown;
  data?: unknown;
}

interface InterceptedResponse {
  status?: number;
  config?: InterceptedRequest;
}

const endpointHeaders: Record<EndpointKind, Map<string, RpcHeaders>> = {
  rpc: new Map(),
  horizon: new Map(),
};
const installedClients = new WeakSet<object>();
const activeRequestSpans = new WeakMap<object, TracingSpan>();

/** Normalize an endpoint URL for prefix matching (no trailing slash, no query/hash). */
function normalizeEndpoint(url: string): string | null {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.search = "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Find the registered endpoint that `requestUrl` belongs to. A request matches
 * `https://rpc.example.com/v1` only at a path boundary, so it never matches
 * `https://rpc.example.com/v10` or `https://rpc.example.com.evil.io`.
 */
function matchEndpoint(kind: EndpointKind, requestUrl: string): RpcHeaders | undefined {
  let best: { length: number; headers: RpcHeaders } | undefined;
  for (const [base, headers] of endpointHeaders[kind]) {
    if (!requestUrl.startsWith(base)) continue;
    const next = requestUrl.charAt(base.length);
    if (next !== "" && next !== "/" && next !== "?" && next !== "#") continue;
    if (!best || base.length > best.length) best = { length: base.length, headers };
  }
  return best?.headers;
}

/** Resolve the absolute URL of an intercepted request. */
function requestUrlOf(config: InterceptedRequest): string | null {
  if (!config.url) return null;
  try {
    return new URL(config.url, config.baseURL).toString();
  } catch {
    return null;
  }
}

function applyHeaders(config: InterceptedRequest, headers: Record<string, string>): void {
  const target = config.headers as
    | (Record<string, unknown> & { set?: (name: string, value: string) => unknown })
    | undefined;
  if (target && typeof target.set === "function") {
    for (const [name, value] of Object.entries(headers)) target.set(name, value);
    return;
  }
  config.headers = { ...(target ?? {}), ...headers };
}

/** Headers to attach to a request for `kind`, or `null` if none are configured. */
function headersForRequest(kind: EndpointKind, config: InterceptedRequest): Record<string, string> | null {
  const url = requestUrlOf(config);
  if (!url) return null;
  const configured = matchEndpoint(kind, url);
  if (!configured) return null;
  // Factories run per request, so rotated tokens are always current.
  return kind === "rpc" ? buildRpcRequestHeaders(configured) : buildHorizonRequestHeaders(configured);
}

function buildRequestAttributes(kind: EndpointKind, config: InterceptedRequest): SpanAttributes {
  const attributes: SpanAttributes = { "stellar_hooks.endpoint": kind };
  const method = typeof config.method === "string" ? config.method.toUpperCase() : undefined;
  if (method && method.length <= 10 && /^[A-Z]+$/.test(method)) {
    attributes["http.method"] = method;
  }
  const origin = safeRequestOrigin(config.url, config.baseURL);
  if (origin) attributes["http.url"] = origin;
  if (kind === "rpc") {
    const rpcMethod = safeRpcMethod(config.data);
    if (rpcMethod) attributes["rpc.method"] = rpcMethod;
  }
  return attributes;
}

function finishRequestSpan(config: unknown, status?: number, error?: unknown): void {
  if (!config || typeof config !== "object") return;
  const span = activeRequestSpans.get(config);
  if (!span) return;
  activeRequestSpans.delete(config);
  if (typeof status === "number") {
    span.setAttribute?.("http.status_code", status);
  }
  if (error !== undefined) {
    endSpanError(span, error);
  } else if (typeof status === "number" && status >= 400) {
    endSpanError(span, new Error(`HTTP ${status}`));
  } else {
    endSpanOk(span);
  }
}

function installInterceptor(kind: EndpointKind, client: unknown): void {
  // An axios instance is a function, not a plain object.
  if (!client || (typeof client !== "object" && typeof client !== "function") || installedClients.has(client)) return;
  const interceptors = (client as Partial<InterceptableClient>).interceptors;
  const request = interceptors?.request;
  if (!request || typeof request.use !== "function") return;
  installedClients.add(client);
  request.use((config) => {
    const headers = headersForRequest(kind, config);
    if (headers) applyHeaders(config, headers);
    const span = startSpan(
      kind === "rpc" ? SPAN_NAMES.rpcRequest : SPAN_NAMES.horizonRequest,
      buildRequestAttributes(kind, config),
    );
    if (span) activeRequestSpans.set(config, span);
    return config;
  });

  const response = interceptors?.response;
  if (response && typeof response.use === "function") {
    response.use(
      (res) => {
        finishRequestSpan(res?.config, res?.status);
        return res;
      },
      (err) => {
        const candidate = err as { config?: unknown; response?: { status?: number } } | null;
        finishRequestSpan(candidate?.config, candidate?.response?.status, err);
        return Promise.reject(err);
      },
    );
  }
}

function sdkClient(kind: EndpointKind): unknown {
  try {
    return kind === "rpc"
      ? (rpc as unknown as { AxiosClient?: unknown }).AxiosClient
      : (Horizon as unknown as { AxiosClient?: unknown }).AxiosClient;
  } catch {
    // Mocked SDK modules may not define the client.
    return undefined;
  }
}

/**
 * Register (or, with no headers, unregister) custom headers for an endpoint.
 * Validates eagerly so misconfiguration fails at setup, not mid-request.
 */
export function registerEndpointHeaders(kind: EndpointKind, url: string, headers?: RpcHeaders): void {
  const base = normalizeEndpoint(url);
  if (!base) return;
  if (!headers) {
    endpointHeaders[kind].delete(base);
    return;
  }
  // Static maps are validated now; factories are validated on each call.
  if (typeof headers !== "function") resolveRpcHeaders(headers);
  endpointHeaders[kind].set(base, headers);
  installInterceptor(kind, sdkClient(kind));
}

/** Remove every registered endpoint header (useful in tests). */
export function clearEndpointHeaders(): void {
  endpointHeaders.rpc.clear();
  endpointHeaders.horizon.clear();
}

/**
 * Resolve the final header set sent to Soroban RPC: `Content-Type` default plus
 * any configured custom headers. Returns `null` when nothing custom is set.
 */
export function buildRpcRequestHeaders(headers?: RpcHeaders): Record<string, string> | null {
  const custom = resolveRpcHeaders(headers);
  if (Object.keys(custom).length === 0) return null;
  return mergeRpcHeaders(DEFAULT_RPC_HEADERS, custom);
}

/**
 * Resolve the final header set sent to Horizon (REST, mostly GET). No default
 * `Content-Type` is added; protected headers are still stripped from custom input.
 */
export function buildHorizonRequestHeaders(headers?: RpcHeaders): Record<string, string> | null {
  const custom = resolveRpcHeaders(headers);
  if (Object.keys(custom).length === 0) return null;
  return mergeRpcHeaders({}, custom);
}

/**
 * Create a Soroban RPC server for `config`. Requests to `config.sorobanRpcUrl`
 * carry `config.rpcHeaders`; requests to any other URL never do.
 *
 * With no extra options the server is constructed exactly as before
 * (`new rpc.Server(url)`).
 */
export function createRpcServer(config: RpcServerConfig, extra?: RpcServerExtraOptions): rpc.Server {
  registerEndpointHeaders("rpc", config.sorobanRpcUrl, config.rpcHeaders);
  if (config.rpcHeaders && typeof config.rpcHeaders !== "function") {
    logger.debug("rpc", "Soroban RPC custom headers registered", {
      url: config.sorobanRpcUrl,
      headers: redactHeaders(resolveRpcHeaders(config.rpcHeaders)),
    });
  }
  return extra ? new rpc.Server(config.sorobanRpcUrl, extra) : new rpc.Server(config.sorobanRpcUrl);
}

/**
 * Create a Horizon server for `config`. Requests to `config.horizonUrl` carry
 * `config.horizonHeaders`. Note: Horizon *streaming* uses `EventSource`, which
 * cannot send custom headers; use a proxy for authenticated streams.
 */
export function createHorizonServer(
  config: HorizonServerConfig,
  extra?: HorizonServerExtraOptions,
): Horizon.Server {
  registerEndpointHeaders("horizon", config.horizonUrl, config.horizonHeaders);
  if (config.horizonHeaders && typeof config.horizonHeaders !== "function") {
    logger.debug("horizon", "Horizon custom headers registered", {
      url: config.horizonUrl,
      headers: redactHeaders(resolveRpcHeaders(config.horizonHeaders)),
    });
  }
  return extra ? new Horizon.Server(config.horizonUrl, extra) : new Horizon.Server(config.horizonUrl);
}
