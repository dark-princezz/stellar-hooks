/**
 * @file logger.ts
 * @description Pluggable hook logger with global and per-hook log levels, plus the
 *              `stellar-hooks:debug` localStorage flag.
 * @package stellar-hooks
 * @license MIT
 */

import { redactSensitiveValues } from "./rpcHeaders";

export const DEBUG_STORAGE_KEY = "stellar-hooks:debug";

// ─── Types ────────────────────────────────────────────────────────────────────

/** Severity of a single log entry, from most to least verbose. */
export type HookLogSeverity = "debug" | "info" | "warn" | "error";

/** Minimum severity to log. `"silent"` turns logging off. */
export type HookLogLevel = HookLogSeverity | "silent";

/** Structured metadata passed to a {@link HookLogger} with every message. */
export interface HookLogContext {
  /** Name of the hook that produced the entry, e.g. `"useStellarAccount"`. */
  hook: string;
  /** Extra fields such as `error`, `attempt`, `method` or `txHash`. */
  [key: string]: unknown;
}

/**
 * Destination for hook diagnostics. Implement this to forward entries to Pino,
 * Winston, Sentry or any other sink. `console` also satisfies it.
 *
 * @example
 * ```ts
 * // Pino takes the metadata first
 * const hookLogger: HookLogger = {
 *   debug: (message, context) => pino.debug(context, message),
 *   info: (message, context) => pino.info(context, message),
 *   warn: (message, context) => pino.warn(context, message),
 *   error: (message, context) => pino.error(context, message),
 * };
 * ```
 */
export interface HookLogger {
  debug(message: string, context: HookLogContext): void;
  info(message: string, context: HookLogContext): void;
  warn(message: string, context: HookLogContext): void;
  error(message: string, context: HookLogContext): void;
}

export interface HookLoggingConfig {
  /** Custom log destination. Defaults to the console. */
  logger?: HookLogger | undefined;
  /**
   * Level for every hook without its own entry in `hooks`. Defaults to `"warn"`
   * when a custom `logger` is set, and to `"silent"` otherwise.
   */
  level?: HookLogLevel | undefined;
  /** Per-hook levels keyed by hook name, e.g. `{ usePayment: "debug" }`. */
  hooks?: Readonly<Record<string, HookLogLevel>> | undefined;
}

/** Logger bound to one hook. Create one with {@link createHookLogger}. */
export interface ScopedHookLogger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
  /**
   * Like `warn`, but also printed when logging has not been configured at all.
   * Reserved for problems a developer should see by default.
   */
  warnByDefault(message: string, context?: Record<string, unknown>): void;
  /** Log an RPC or query call at `debug`. */
  rpc(method: string, params?: unknown): void;
  /** Log a state transition at `debug`. */
  stateTransition(fromState: string, toState: string, details?: unknown): void;
}

// ─── Configuration ────────────────────────────────────────────────────────────

interface LoggingState {
  base: HookLoggingConfig;
  /** Configs added by mounted providers; the most recent one wins. */
  layers: HookLoggingConfig[];
}

// The package ships a separate bundle per hook (`stellar-hooks/usePayment`), so
// module state would not be shared between them. Keep it on globalThis instead.
const STATE_KEY = Symbol.for("stellar-hooks:logging");
const globalStore = globalThis as unknown as Record<symbol, LoggingState | undefined>;

function getState(): LoggingState {
  let state = globalStore[STATE_KEY];
  if (!state) {
    state = { base: {}, layers: [] };
    globalStore[STATE_KEY] = state;
  }
  return state;
}

/**
 * Set the app-wide logging configuration, replacing any earlier call.
 * Call `configureHookLogging({})` to restore the defaults.
 *
 * In React apps you can use the provider's `logging` prop instead.
 *
 * @example
 * ```ts
 * configureHookLogging({
 *   logger: myLogger,
 *   level: "warn",
 *   hooks: { usePayment: "debug", useStellarAccount: "silent" },
 * });
 * ```
 */
export function configureHookLogging(config: HookLoggingConfig): void {
  getState().base = config;
}

/**
 * Add a configuration that takes priority over `configureHookLogging` until the
 * returned function is called. Used by the provider's `logging` prop.
 *
 * @internal
 */
export function registerHookLogging(config: HookLoggingConfig): () => void {
  const state = getState();
  // Copy so that registering the same object twice gives two distinct layers.
  const layer = { ...config };
  state.layers.push(layer);
  return () => {
    state.layers = state.layers.filter((entry) => entry !== layer);
  };
}

/** First value found, searching the newest provider layer first. */
function lookup<T>(read: (config: HookLoggingConfig) => T | undefined): T | undefined {
  const { base, layers } = getState();
  for (let i = layers.length - 1; i >= 0; i--) {
    const value = read(layers[i]!);
    if (value !== undefined) return value;
  }
  return read(base);
}

// ─── Debug flag ───────────────────────────────────────────────────────────────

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

function safeText(text: string): string {
  return redactionEnabled ? String(redactSensitive(text)) : text;
}

// ─── Level resolution ─────────────────────────────────────────────────────────

const LEVEL_RANK: Record<HookLogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  silent: 4,
};

function resolveLevel(
  hook: string,
  parent: string | undefined,
  fallback: HookLogLevel,
): HookLogLevel {
  // "useLiquidityPool-deposit" also answers to "useLiquidityPool".
  const names = [hook, hook.split("-")[0]!, ...(parent ? [parent] : [])];
  for (const name of names) {
    const level = lookup(({ hooks }) =>
      hooks && Object.prototype.hasOwnProperty.call(hooks, name) ? hooks[name] : undefined,
    );
    if (level !== undefined) return level;
  }

  if (isDebugLoggingEnabled()) return "debug";
  return (
    lookup(({ level }) => level) ??
    (lookup(({ logger: sink }) => sink) ? "warn" : fallback)
  );
}

/**
 * Level currently in effect for a hook. Resolved in this order:
 * 1. the hook's own entry in `hooks`
 * 2. `"debug"` when the debug flag is on
 * 3. the global `level`
 * 4. `"warn"` with a custom logger, otherwise `"silent"`
 *
 * @param hook - Hook name, e.g. `"usePayment"`
 * @param parent - Internal hook it is built on, used when `hook` has no entry
 */
export function getHookLogLevel(hook: string, parent?: string): HookLogLevel {
  return resolveLevel(hook, parent, "silent");
}

// ─── Output ───────────────────────────────────────────────────────────────────

interface LogEntry {
  severity: HookLogSeverity;
  hook: string;
  parent?: string | undefined;
  message: string;
  context?: Record<string, unknown> | undefined;
  /** Arguments for the default console output. */
  consoleArgs: unknown[];
  /** Level to use when nothing is configured. */
  fallback?: HookLogLevel;
}

function emit({
  severity,
  hook,
  parent,
  message,
  context,
  consoleArgs,
  fallback = "silent",
}: LogEntry): void {
  if (LEVEL_RANK[severity] < LEVEL_RANK[resolveLevel(hook, parent, fallback)]) return;

  // Header-style credentials are always masked; payloads unless redaction is off.
  const mask = (value: unknown): unknown => {
    const headersMasked = redactSensitiveValues(value);
    return redactionEnabled ? redactSensitive(headersMasked) : headersMasked;
  };

  const sink = lookup(({ logger: custom }) => custom);
  if (!sink) {
    console[severity](...consoleArgs.map(mask));
    return;
  }

  try {
    sink[severity](safeText(message), { ...(mask(context ?? {}) as Record<string, unknown>), hook });
  } catch {
    // A failing log sink must never break a query or a transaction.
  }
}

/**
 * Create a logger bound to a hook name. Entries are filtered by that hook's
 * level and sent to the configured {@link HookLogger}.
 *
 * @param hook - Hook name shown in log entries and matched against `hooks`
 * @param parent - Internal hook it is built on, whose level applies as a fallback
 *
 * @example
 * ```ts
 * const log = createHookLogger("useMyHook");
 * log.debug("Cache hit", { key });
 * ```
 */
export function createHookLogger(hook: string, parent?: string): ScopedHookLogger {
  const write =
    (severity: HookLogSeverity) =>
    (message: string, context?: Record<string, unknown>): void =>
      emit({
        severity,
        hook,
        parent,
        message,
        context,
        consoleArgs: [`[stellar-hooks:${hook}] ${message}`, ...(context ? [context] : [])],
      });

  return {
    debug: write("debug"),
    info: write("info"),
    warn: write("warn"),
    error: write("error"),

    warnByDefault(message, context) {
      emit({
        severity: "warn",
        hook,
        parent,
        message,
        context,
        consoleArgs: [
          `[${parent ?? hook}] ${message}`,
          ...(context && isDebugLoggingEnabled() ? [context] : []),
        ],
        fallback: "warn",
      });
    },

    rpc(method, params) {
      emit({
        severity: "debug",
        hook,
        parent,
        message: `Call: ${method}`,
        context: { method, params },
        consoleArgs: [`[stellar-hooks:rpc] [${hook}] Call: ${method}`, { params }],
      });
    },

    stateTransition(fromState, toState, details) {
      emit({
        severity: "debug",
        hook,
        parent,
        message: `${fromState} -> ${toState}`,
        context: { fromState, toState, details },
        consoleArgs: [
          `[stellar-hooks:state] [${hook}] ${fromState} -> ${toState}`,
          details ?? "",
        ],
      });
    },
  };
}

function writeTagged(
  severity: HookLogSeverity,
  tag: string,
  message: string,
  args: unknown[],
): void {
  emit({
    severity,
    hook: tag,
    message,
    context: args.length > 0 ? { args } : undefined,
    consoleArgs: [`[stellar-hooks:${tag}] ${message}`, ...args],
  });
}

/**
 * Structured debug logger for hooks, RPC calls, retries, and state transitions.
 * The `tag` / `hook` argument is the name matched against per-hook levels.
 */
export const logger = {
  isEnabled: isDebugLoggingEnabled,

  debug(tag: string, message: string, ...args: unknown[]): void {
    writeTagged("debug", tag, message, args);
  },

  info(tag: string, message: string, ...args: unknown[]): void {
    writeTagged("info", tag, message, args);
  },

  warn(tag: string, message: string, ...args: unknown[]): void {
    writeTagged("warn", tag, message, args);
  },

  error(tag: string, message: string, ...args: unknown[]): void {
    writeTagged("error", tag, message, args);
  },

  /**
   * Log an RPC request and optional response. Filtered under the name `"rpc"`.
   */
  logRpc(method: string, params?: unknown, result?: unknown): void {
    emit({
      severity: "debug",
      hook: "rpc",
      message: `Call: ${method}`,
      context: { method, params, result },
      consoleArgs: [`[stellar-hooks:rpc] Call: ${method}`, { params, result }],
    });
  },

  /**
   * Log an RPC retry attempt with failure details.
   */
  logRetry(hook: string, attempt: number, maxRetries: number, error?: unknown): void {
    emit({
      severity: "warn",
      hook,
      message: `Attempt ${attempt}/${maxRetries}`,
      context: { attempt, maxRetries, error },
      consoleArgs: [
        `[stellar-hooks:retry] [${hook}] Attempt ${attempt}/${maxRetries}`,
        error ?? "",
      ],
    });
  },

  /**
   * Log an internal hook state transition.
   */
  logStateTransition(hook: string, fromState: string, toState: string, details?: unknown): void {
    createHookLogger(hook).stateTransition(fromState, toState, details);
  },
};

export const debugLogger = logger;
