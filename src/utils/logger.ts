/**
 * @file logger.ts
 * @description Pluggable hook logger with global and per-hook log levels, plus the
 *              `stellar-hooks:debug` localStorage flag.
 * @package stellar-hooks
 * @license MIT
 */

import { redactSensitiveValues } from "./rpcHeaders";

export const DEBUG_STORAGE_KEY = "stellar-hooks:debug";

/**
 * Redact credential-like keys (`Authorization`, `x-api-key`, tokens, …) from
 * structured log arguments so API keys never reach the console.
 */
function safeArgs(args: unknown[]): unknown[] {
  return args.map((arg) => redactSensitiveValues(arg));
}

let memoryDebugOverride: boolean | null = null;

/**
 * Returns true if debug logging is enabled via in-memory toggle or `stellar-hooks:debug` flag in localStorage.
 * Safe to execute in server-side / SSR environments.
 */
export function isDebugLoggingEnabled(): boolean {
  if (memoryDebugOverride !== null) {
    return memoryDebugOverride;
  }

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const flag = localStorage.getItem(DEBUG_STORAGE_KEY);
      if (!flag) return false;
      const normalized = flag.trim().toLowerCase();
      return (
        normalized === "true" ||
        normalized === "1" ||
        normalized === "*" ||
        normalized === "stellar-hooks" ||
        normalized.startsWith("stellar-hooks")
      );
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Programmatically enable, disable, or reset the debug logging flag.
 *
 * @param enabled - `true` to enable, `false` to disable, or `null` to clear the override and rely on localStorage.
 */
export function setDebugLogging(enabled: boolean | null): void {
  memoryDebugOverride = enabled;

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      if (enabled === true) {
        localStorage.setItem(DEBUG_STORAGE_KEY, "true");
      } else if (enabled === false || enabled === null) {
        localStorage.removeItem(DEBUG_STORAGE_KEY);
      }
    } catch {
      // Ignore localStorage access restrictions
    }
  }
}

/**
 * Enable verbose debug logging across all hooks.
 */
export function enableDebugLogging(): void {
  setDebugLogging(true);
}

/**
 * Turn the debug flag off. Levels set through `configureHookLogging` or the
 * provider's `logging` prop still apply.
 */
export function disableDebugLogging(): void {
  setDebugLogging(false);
}

// ─── Redaction ────────────────────────────────────────────────────────────────

export const REDACTED = "[REDACTED]";

let redactionEnabled = true;

/**
 * Turn redaction of sensitive log payloads on or off. It is **on by default**; disable it only
 * while debugging locally, since signatures and signed XDR can then appear in the console.
 */
export function setLogRedaction(enabled: boolean): void {
  redactionEnabled = enabled;
}

/** Whether sensitive payloads are currently masked in log output. */
export function isLogRedactionEnabled(): boolean {
  return redactionEnabled;
}

const SENSITIVE_KEY = /sign(ature|ed)|xdr|secret|seed|private|mnemonic|payload|authorization|(auth|access|api)[-_]?token/i;
/** Long base64 blobs are almost always XDR envelopes or signatures. */
const BASE64_BLOB = /^[A-Za-z0-9+/_-]{80,}={0,2}$/;
/** Stellar secret seeds. */
const SECRET_SEED = /\bS[A-Z2-7]{55}\b/g;

/**
 * Return a copy of `value` with signatures, signed/unsigned XDR, secret seeds and similar payloads
 * replaced by `[REDACTED]`. Keys such as `signature`, `signedXdr`, `xdr`, `secret`, `token` are masked
 * wholesale; any other long base64 string is masked too.
 */
export function redactSensitive(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") {
    if (BASE64_BLOB.test(value)) return REDACTED;
    return value.replace(SECRET_SEED, REDACTED);
  }
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => redactSensitive(v, seen));
  if (value instanceof Error) {
    const err = new Error(String(redactSensitive(value.message, seen)));
    err.name = value.name;
    return err;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) && v != null ? REDACTED : redactSensitive(v, seen);
  }
  return out;
}

function safe(args: unknown[]): unknown[] {
  return redactionEnabled ? args.map((a) => redactSensitive(a)) : args;
}

function safeText(text: string): string {
  return redactionEnabled ? String(redactSensitive(text)) : text;
}

/**
 * Structured debug logger for hooks, RPC calls, retries, and state transitions.
 * Signatures, signed XDR and similar payloads are masked unless `setLogRedaction(false)` is called.
 */
export const logger = {
  isEnabled: isDebugLoggingEnabled,

  debug(tag: string, message: string, ...args: unknown[]): void {
    if (!isDebugLoggingEnabled()) return;
    console.debug(`[stellar-hooks:${tag}] ${message}`, ...safeArgs(args));
  },

  info(tag: string, message: string, ...args: unknown[]): void {
    if (!isDebugLoggingEnabled()) return;
    console.info(`[stellar-hooks:${tag}] ${message}`, ...safeArgs(args));
  },

  warn(tag: string, message: string, ...args: unknown[]): void {
    if (!isDebugLoggingEnabled()) return;
    console.warn(`[stellar-hooks:${tag}] ${message}`, ...safeArgs(args));
  },

  error(tag: string, message: string, ...args: unknown[]): void {
    if (!isDebugLoggingEnabled()) return;
    console.error(`[stellar-hooks:${tag}] ${message}`, ...safeArgs(args));
  },

  /**
   * Log an RPC request and optional response. Filtered under the name `"rpc"`.
   */
  logRpc(method: string, params?: unknown, result?: unknown): void {
    if (!isDebugLoggingEnabled()) return;
    console.debug(`[stellar-hooks:rpc] Call: ${method}`, redactSensitiveValues({ params, result }));
  },

  /**
   * Log an RPC retry attempt with failure details.
   */
  logRetry(hook: string, attempt: number, maxRetries: number, error?: unknown): void {
    if (!isDebugLoggingEnabled()) return;
    console.warn(`[stellar-hooks:retry] [${hook}] Attempt ${attempt}/${maxRetries}`, redactSensitiveValues(error ?? ""));
  },

  /**
   * Log an internal hook state transition.
   */
  logStateTransition(hook: string, fromState: string, toState: string, details?: unknown): void {
    if (!isDebugLoggingEnabled()) return;
    console.debug(`[stellar-hooks:state] [${hook}] ${fromState} -> ${toState}`, redactSensitiveValues(details ?? ""));
  },
};

export const debugLogger = logger;
