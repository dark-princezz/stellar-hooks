/**
 * @file rpcHeaders.ts
 * @description Custom request headers for authenticated Soroban RPC / Horizon
 * providers, with safe merging and redaction for logs and diagnostics.
 * @package stellar-hooks
 * @license MIT
 *
 * SECURITY: anything you configure here is sent from the browser and therefore
 * visible to every user of your app (DevTools → Network). Never put a private
 * provider API key in a client bundle; route requests through a backend proxy
 * instead. See `docs/guides/rpc-custom-headers.md`.
 */

/** A static map of header names to values. */
export type RpcHeaderMap = Readonly<Record<string, string>>;

/**
 * A function returning headers. Called every time a server instance is created,
 * so it can return short-lived tokens (for example a session JWT issued by your
 * own backend). It must be synchronous; fetch async tokens ahead of time.
 */
export type RpcHeadersFactory = () => Record<string, string>;

/** Custom headers for an RPC / Horizon endpoint: a static map or a factory. */
export type RpcHeaders = RpcHeaderMap | RpcHeadersFactory;

/** Value substituted for sensitive header values in logs and diagnostics. */
export const REDACTED_HEADER_VALUE = "[REDACTED]";

/** Headers always sent to Soroban RPC (JSON-RPC over HTTP POST). */
export const DEFAULT_RPC_HEADERS: RpcHeaderMap = Object.freeze({
  "Content-Type": "application/json",
});

/**
 * Header names that callers may not override. Replacing `Content-Type` would
 * break JSON-RPC parsing on the provider side; `Host`/`Content-Length` are
 * managed by the HTTP client.
 */
const PROTECTED_HEADERS = new Set(["content-type", "content-length", "host"]);

/** Header names that browsers refuse to let scripts set (forbidden headers). */
const FORBIDDEN_BROWSER_HEADERS = new Set([
  "accept-charset",
  "accept-encoding",
  "connection",
  "cookie",
  "date",
  "origin",
  "referer",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
]);

const SENSITIVE_HEADER_PATTERNS: readonly RegExp[] = [
  /^authorization$/i,
  /^proxy-authorization$/i,
  /^cookie$/i,
  /^set-cookie$/i,
  /api[-_]?key/i,
  /token/i,
  /secret/i,
  /password/i,
  /session/i,
  /signature/i,
  /credential/i,
];

/** RFC 7230 `token` characters allowed in a header field name. */
const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** Error thrown for invalid header configuration. Never contains header values. */
export class RpcHeaderConfigError extends Error {
  readonly headerName: string;

  constructor(headerName: string, reason: string) {
    super(`[stellar-hooks] Invalid RPC header "${headerName}": ${reason}`);
    this.name = "RpcHeaderConfigError";
    this.headerName = headerName;
  }
}

/** Whether a header carries credentials and must never be logged in clear. */
export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER_PATTERNS.some((pattern) => pattern.test(name));
}

function assertValidHeader(name: string, value: unknown): asserts value is string {
  if (!HEADER_NAME_RE.test(name)) {
    throw new RpcHeaderConfigError(name, "name contains characters not allowed in HTTP headers.");
  }
  if (typeof value !== "string") {
    throw new RpcHeaderConfigError(name, "value must be a string.");
  }
  // Reject CR/LF/NUL to prevent header injection / request smuggling.
  if (value.includes("\r") || value.includes("\n") || value.includes("\u0000")) {
    throw new RpcHeaderConfigError(name, "value must not contain line breaks or NUL characters.");
  }
  if (FORBIDDEN_BROWSER_HEADERS.has(name.toLowerCase())) {
    throw new RpcHeaderConfigError(name, "browsers do not allow scripts to set this header.");
  }
}

/**
 * Resolve a header map or factory to a validated plain object.
 * Throws {@link RpcHeaderConfigError} (without the header value) on bad input.
 */
export function resolveRpcHeaders(headers?: RpcHeaders | null): Record<string, string> {
  if (!headers) return {};
  const raw = typeof headers === "function" ? headers() : headers;
  if (!raw || typeof raw !== "object") return {};

  const resolved: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    assertValidHeader(name, value);
    resolved[name] = value;
  }
  return resolved;
}

/**
 * Merge custom headers over defaults, case-insensitively.
 *
 * - A custom header replaces a default with the same name (ignoring case).
 * - Protected headers (`Content-Type`, `Content-Length`, `Host`) can never be
 *   overridden: the default value wins and the custom one is dropped.
 * - Inputs are not mutated.
 */
export function mergeRpcHeaders(
  defaults: RpcHeaderMap,
  custom: RpcHeaderMap,
): Record<string, string> {
  const byLowerName = new Map<string, [string, string]>();

  for (const [name, value] of Object.entries(defaults)) {
    byLowerName.set(name.toLowerCase(), [name, value]);
  }

  for (const [name, value] of Object.entries(custom)) {
    const lower = name.toLowerCase();
    if (PROTECTED_HEADERS.has(lower)) continue;
    byLowerName.set(lower, [name, value]);
  }

  const merged: Record<string, string> = {};
  for (const [name, value] of byLowerName.values()) merged[name] = value;
  return merged;
}

/** Return a copy of `headers` with every sensitive value replaced. */
export function redactHeaders(headers: RpcHeaderMap | null | undefined): Record<string, string> {
  const redacted: Record<string, string> = {};
  if (!headers) return redacted;
  for (const [name, value] of Object.entries(headers)) {
    redacted[name] = isSensitiveHeader(name) ? REDACTED_HEADER_VALUE : value;
  }
  return redacted;
}

/** FNV-1a 32-bit hash, used so cache keys never contain raw secrets. */
function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Stable, order-independent fingerprint of a header map. Header values are
 * hashed, so the fingerprint is safe to use as a cache key or memo dependency.
 * Returns `""` when there are no headers.
 */
export function headersFingerprint(headers: RpcHeaderMap | null | undefined): string {
  if (!headers) return "";
  const entries = Object.entries(headers)
    .map(([name, value]) => `${name.toLowerCase()}:${fnv1a(value)}`)
    .sort();
  return entries.join("|");
}

/**
 * Deep-redact sensitive keys inside an arbitrary value before logging it.
 * Plain objects and arrays are copied; anything else is returned untouched.
 * Returns the original reference when nothing needed redacting.
 */
export function redactSensitiveValues<T>(value: T, depth = 0, seen = new WeakSet<object>()): T {
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (seen.has(value as object)) return value;
  seen.add(value as object);

  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const redacted = redactSensitiveValues(item, depth + 1, seen);
      if (redacted !== item) changed = true;
      return redacted;
    });
    return (changed ? next : value) as T;
  }

  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveHeader(key) && item !== undefined && item !== null) {
      next[key] = REDACTED_HEADER_VALUE;
      changed = true;
      continue;
    }
    const redacted = redactSensitiveValues(item, depth + 1, seen);
    if (redacted !== item) changed = true;
    next[key] = redacted;
  }
  return (changed ? next : value) as T;
}
