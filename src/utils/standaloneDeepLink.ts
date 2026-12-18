/**
 * @file standaloneDeepLink.ts
 * @description Persist and restore app state across a round trip to an external
 * wallet app when running as an installed PWA (`display-mode: standalone`).
 * @package stellar-hooks
 * @license MIT
 *
 * Flow:
 *  1. Before redirecting to the wallet, call {@link savePendingDeepLinkState}
 *     with whatever the app needs to resume (route, form values, unsigned XDR…).
 *     It returns a one-time id and a return URL carrying that id.
 *  2. The wallet sends the user back to the return URL (or the OS simply
 *     resumes/relaunches the PWA at its `start_url`).
 *  3. On launch / resume, call {@link consumeDeepLinkReturn}: it parses the
 *     callback safely, matches the id, restores the saved state, and deletes it
 *     so a reload or back-navigation can't replay it.
 *
 * Only non-secret state should be persisted: it lives in `localStorage`.
 */

/** Query parameter flagging a URL as a wallet return. */
export const DEEP_LINK_RETURN_PARAM = "sh_return";
/** Query parameter carrying the one-time pending-state id. */
export const DEEP_LINK_ID_PARAM = "sh_rid";
/** Default storage key for the pending-state envelope. */
export const DEFAULT_DEEP_LINK_STORAGE_KEY = "stellar-hooks:pending-deeplink";
/** Default lifetime of a pending state: 15 minutes. */
export const DEFAULT_DEEP_LINK_TTL_MS = 15 * 60 * 1000;

/** Callback parameters a wallet may append to the return URL. */
const CALLBACK_PARAMS = ["signed_xdr", "xdr", "hash", "tx_hash", "status", "error", "public_key"] as const;

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const HASH_RE = /^[a-fA-F0-9]{64}$/;
const PUBLIC_KEY_RE = /^G[A-Z2-7]{55}$/;
/** Upper bound for an XDR envelope accepted from a URL (bytes of base64). */
const MAX_XDR_LENGTH = 100_000;
const MAX_ERROR_LENGTH = 500;
const ENVELOPE_VERSION = 1;

/** True when `value` contains ASCII control characters (CR, LF, NUL, …). */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Replace ASCII control characters with spaces. */
function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    out += code < 0x20 || code === 0x7f ? " " : value[i];
  }
  return out;
}

/** Minimal synchronous storage surface (satisfied by `localStorage`). */
export interface DeepLinkStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What is written to storage before leaving for the wallet. */
export interface PendingDeepLinkEnvelope<TState = unknown> {
  v: typeof ENVELOPE_VERSION;
  id: string;
  createdAt: number;
  expiresAt: number;
  /** In-app path to navigate back to after restore (same-origin only). */
  returnPath: string | null;
  state: TState;
}

/** Validated values parsed from a wallet callback URL. */
export interface DeepLinkCallbackPayload {
  signedXdr?: string;
  txHash?: string;
  status?: "success" | "cancelled" | "error";
  error?: string;
  publicKey?: string;
}

export type ParsedDeepLinkReturn =
  | { kind: "none" }
  | { kind: "return"; id: string | null; payload: DeepLinkCallbackPayload }
  | { kind: "malformed"; reason: string };

export type DeepLinkRestoreResult<TState = unknown> =
  /** Nothing to restore: no callback params and no pending state. */
  | { status: "none" }
  /** Callback matched the saved state. */
  | {
      status: "restored";
      state: TState;
      returnPath: string | null;
      payload: DeepLinkCallbackPayload;
    }
  /**
   * The app was resumed/relaunched without callback params while a pending
   * state existed (typical on iOS, where wallets cannot reopen a standalone PWA
   * by URL). The outcome is unknown: poll the network for the transaction.
   */
  | { status: "resumed"; state: TState; returnPath: string | null }
  /** Pending state existed but had expired; it was discarded. */
  | { status: "expired" }
  /** Callback params were present but invalid or did not match; ignored. */
  | { status: "invalid"; reason: string };

export interface SavePendingDeepLinkOptions<TState> {
  state: TState;
  /** Same-origin path to return to, e.g. `"/checkout?step=2"`. */
  returnPath?: string;
  /** Absolute URL the wallet should return to. Defaults to the current location. */
  returnUrl?: string;
  ttlMs?: number;
  storage?: DeepLinkStorage | null;
  storageKey?: string;
  /** Injectable clock and id generator for deterministic tests. */
  now?: () => number;
  generateId?: () => string;
}

export interface ConsumeDeepLinkReturnOptions {
  /** URL to inspect. Defaults to `window.location.href`. */
  url?: string;
  storage?: DeepLinkStorage | null;
  storageKey?: string;
  /**
   * Restore pending state even when the URL carries no callback params (app
   * resumed manually). Default `true`; set `false` to require a callback.
   */
  restoreWithoutCallback?: boolean;
  /** Remove the return params from the address bar after consuming. Default `true`. */
  cleanUrl?: boolean;
  now?: () => number;
}

// ─── Environment helpers ──────────────────────────────────────────────────────

function defaultStorage(): DeepLinkStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    // Access can throw (Safari private mode, sandboxed iframes).
    return null;
  }
}

function defaultId(): string {
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Detect whether the app is running as an installed PWA.
 * Checks `display-mode: standalone|fullscreen|minimal-ui`, iOS
 * `navigator.standalone`, and Android TWA referrers. SSR-safe.
 */
export function isStandaloneDisplayMode(win: Window | undefined = typeof window !== "undefined" ? window : undefined): boolean {
  if (!win) return false;
  try {
    if (typeof win.matchMedia === "function") {
      for (const mode of ["standalone", "fullscreen", "minimal-ui"]) {
        if (win.matchMedia(`(display-mode: ${mode})`).matches) return true;
      }
    }
  } catch {
    /* matchMedia unsupported */
  }
  const nav = win.navigator as Navigator & { standalone?: boolean };
  if (nav && nav.standalone === true) return true;
  try {
    if (win.document?.referrer?.startsWith("android-app://")) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/** Accept only same-origin relative paths to avoid open redirects. */
function sanitizeReturnPath(path: string | undefined | null): string | null {
  if (!path || typeof path !== "string") return null;
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  if (hasControlChars(path)) return null;
  return path;
}

function safeUrl(url: string | undefined): URL | null {
  try {
    const base = typeof window !== "undefined" ? window.location.href : "http://localhost/";
    return new URL(url ?? base, base);
  } catch {
    return null;
  }
}

// ─── Return URL ───────────────────────────────────────────────────────────────

/** Append the return marker and one-time id to `baseUrl`. */
export function buildDeepLinkReturnUrl(baseUrl: string, id: string): string {
  if (!ID_RE.test(id)) throw new Error("[stellar-hooks] Invalid deep-link id.");
  const url = new URL(baseUrl);
  // Drop stale return params from an earlier round trip.
  for (const name of [DEEP_LINK_RETURN_PARAM, DEEP_LINK_ID_PARAM, ...CALLBACK_PARAMS]) {
    url.searchParams.delete(name);
  }
  url.searchParams.set(DEEP_LINK_RETURN_PARAM, "1");
  url.searchParams.set(DEEP_LINK_ID_PARAM, id);
  return url.toString();
}

// ─── Persist ──────────────────────────────────────────────────────────────────

/**
 * Persist `state` before redirecting to an external wallet.
 * Returns the one-time id and a return URL to hand to the wallet (for example
 * as the SEP-7 `callback`). Overwrites any earlier pending state.
 *
 * @throws if storage is unavailable or the state cannot be serialized.
 */
export function savePendingDeepLinkState<TState>(
  options: SavePendingDeepLinkOptions<TState>,
): { id: string; returnUrl: string; envelope: PendingDeepLinkEnvelope<TState> } {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (!storage) {
    throw new Error("[stellar-hooks] Storage is unavailable; cannot persist deep-link state.");
  }
  const now = (options.now ?? Date.now)();
  const id = (options.generateId ?? defaultId)();
  if (!ID_RE.test(id)) throw new Error("[stellar-hooks] Invalid deep-link id.");

  const envelope: PendingDeepLinkEnvelope<TState> = {
    v: ENVELOPE_VERSION,
    id,
    createdAt: now,
    expiresAt: now + Math.max(0, options.ttlMs ?? DEFAULT_DEEP_LINK_TTL_MS),
    returnPath: sanitizeReturnPath(options.returnPath),
    state: options.state,
  };

  storage.setItem(options.storageKey ?? DEFAULT_DEEP_LINK_STORAGE_KEY, JSON.stringify(envelope));

  const base = options.returnUrl ?? safeUrl(undefined)?.toString() ?? "http://localhost/";
  return { id, returnUrl: buildDeepLinkReturnUrl(base, id), envelope };
}

/** Read the pending envelope without consuming it. Invalid data is discarded. */
export function readPendingDeepLinkState<TState = unknown>(
  storage: DeepLinkStorage | null = defaultStorage(),
  storageKey: string = DEFAULT_DEEP_LINK_STORAGE_KEY,
): PendingDeepLinkEnvelope<TState> | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(storageKey);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingDeepLinkEnvelope<TState>> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.v !== ENVELOPE_VERSION ||
      typeof parsed.id !== "string" ||
      !ID_RE.test(parsed.id) ||
      typeof parsed.createdAt !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      !("state" in parsed)
    ) {
      storage.removeItem(storageKey);
      return null;
    }
    return {
      v: ENVELOPE_VERSION,
      id: parsed.id,
      createdAt: parsed.createdAt,
      expiresAt: parsed.expiresAt,
      returnPath: sanitizeReturnPath(parsed.returnPath ?? null),
      state: parsed.state as TState,
    };
  } catch {
    // Corrupted JSON: remove it so we don't fail on every launch.
    try {
      storage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
    return null;
  }
}

/** Remove any pending state (e.g. when the user cancels before redirecting). */
export function clearPendingDeepLinkState(
  storage: DeepLinkStorage | null = defaultStorage(),
  storageKey: string = DEFAULT_DEEP_LINK_STORAGE_KEY,
): void {
  try {
    storage?.removeItem(storageKey);
  } catch {
    /* ignore */
  }
}

// ─── Parse ────────────────────────────────────────────────────────────────────

/**
 * Parse wallet callback parameters from `url` (query string and hash).
 * Never throws: malformed input yields `{ kind: "malformed" }`.
 */
export function parseDeepLinkReturn(url: string | undefined): ParsedDeepLinkReturn {
  const parsedUrl = safeUrl(url);
  if (!parsedUrl) return { kind: "malformed", reason: "unparseable-url" };

  const params = new URLSearchParams(parsedUrl.search);
  // Some wallets return parameters in the fragment.
  if (parsedUrl.hash.length > 1) {
    const hashParams = new URLSearchParams(parsedUrl.hash.slice(1));
    hashParams.forEach((value, key) => {
      if (!params.has(key)) params.set(key, value);
    });
  }

  const hasMarker = params.get(DEEP_LINK_RETURN_PARAM) === "1";
  const rawId = params.get(DEEP_LINK_ID_PARAM);
  const hasCallbackParams = CALLBACK_PARAMS.some((name) => params.has(name));
  if (!hasMarker && rawId === null && !hasCallbackParams) return { kind: "none" };

  if (rawId !== null && !ID_RE.test(rawId)) return { kind: "malformed", reason: "invalid-id" };

  const payload: DeepLinkCallbackPayload = {};

  const xdrValue = params.get("signed_xdr") ?? params.get("xdr");
  if (xdrValue !== null) {
    // URLSearchParams decodes "+" as space; restore it for base64.
    const normalized = xdrValue.replace(/ /g, "+");
    if (normalized.length === 0 || normalized.length > MAX_XDR_LENGTH || !BASE64_RE.test(normalized)) {
      return { kind: "malformed", reason: "invalid-xdr" };
    }
    payload.signedXdr = normalized;
  }

  const hashValue = params.get("hash") ?? params.get("tx_hash");
  if (hashValue !== null) {
    if (!HASH_RE.test(hashValue)) return { kind: "malformed", reason: "invalid-hash" };
    payload.txHash = hashValue.toLowerCase();
  }

  const statusValue = params.get("status");
  if (statusValue !== null) {
    const normalized = statusValue.toLowerCase();
    if (normalized === "success" || normalized === "ok" || normalized === "signed") payload.status = "success";
    else if (normalized === "cancelled" || normalized === "canceled" || normalized === "rejected") payload.status = "cancelled";
    else if (normalized === "error" || normalized === "failed") payload.status = "error";
    else return { kind: "malformed", reason: "invalid-status" };
  }

  const errorValue = params.get("error");
  if (errorValue !== null) {
    // Treat as untrusted display text: strip control chars and cap length.
    payload.error = stripControlChars(errorValue).slice(0, MAX_ERROR_LENGTH);
    payload.status ??= "error";
  }

  const publicKeyValue = params.get("public_key");
  if (publicKeyValue !== null) {
    if (!PUBLIC_KEY_RE.test(publicKeyValue)) return { kind: "malformed", reason: "invalid-public-key" };
    payload.publicKey = publicKeyValue;
  }

  return { kind: "return", id: rawId, payload };
}

/** Return `url` without return-marker / callback params (for history.replaceState). */
export function stripDeepLinkReturnParams(url: string): string {
  const parsed = safeUrl(url);
  if (!parsed) return url;
  for (const name of [DEEP_LINK_RETURN_PARAM, DEEP_LINK_ID_PARAM, ...CALLBACK_PARAMS]) {
    parsed.searchParams.delete(name);
  }
  if (parsed.hash.length > 1) {
    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    let touched = false;
    for (const name of [DEEP_LINK_RETURN_PARAM, DEEP_LINK_ID_PARAM, ...CALLBACK_PARAMS]) {
      if (hashParams.has(name)) {
        hashParams.delete(name);
        touched = true;
      }
    }
    if (touched) {
      const rest = hashParams.toString();
      parsed.hash = rest ? `#${rest}` : "";
    }
  }
  return parsed.toString();
}

function replaceAddressBar(url: string): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  try {
    const cleaned = stripDeepLinkReturnParams(url);
    if (cleaned !== window.location.href) {
      window.history.replaceState(window.history.state, "", cleaned);
    }
  } catch {
    /* ignore (sandboxed or cross-origin) */
  }
}

// ─── Consume ──────────────────────────────────────────────────────────────────

/**
 * Inspect the current launch URL and restore pending state exactly once.
 *
 * - Pending state is always removed once inspected (restored, expired, or a
 *   mismatched callback), so reloads cannot replay it.
 * - Callback params in the URL are stripped from the address bar.
 * - Malformed callbacks never throw; they return `{ status: "invalid" }` and
 *   leave a valid pending state in place so a correct callback can still land.
 */
export function consumeDeepLinkReturn<TState = unknown>(
  options: ConsumeDeepLinkReturnOptions = {},
): DeepLinkRestoreResult<TState> {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const storageKey = options.storageKey ?? DEFAULT_DEEP_LINK_STORAGE_KEY;
  const now = (options.now ?? Date.now)();
  const url = options.url ?? (typeof window !== "undefined" ? window.location.href : undefined);
  const cleanUrl = options.cleanUrl ?? true;
  const restoreWithoutCallback = options.restoreWithoutCallback ?? true;

  const parsed = parseDeepLinkReturn(url);
  if (parsed.kind !== "none" && cleanUrl && url) replaceAddressBar(url);

  if (parsed.kind === "malformed") {
    return { status: "invalid", reason: parsed.reason };
  }

  const pending = readPendingDeepLinkState<TState>(storage, storageKey);

  if (!pending) {
    return parsed.kind === "return"
      ? { status: "invalid", reason: "no-pending-state" }
      : { status: "none" };
  }

  if (pending.expiresAt <= now) {
    clearPendingDeepLinkState(storage, storageKey);
    return { status: "expired" };
  }

  if (parsed.kind === "return") {
    if (parsed.id !== null && parsed.id !== pending.id) {
      // A stale or forged callback: drop the pending state so it can't be
      // paired with a later replayed URL either.
      clearPendingDeepLinkState(storage, storageKey);
      return { status: "invalid", reason: "id-mismatch" };
    }
    clearPendingDeepLinkState(storage, storageKey);
    return {
      status: "restored",
      state: pending.state,
      returnPath: pending.returnPath,
      payload: parsed.payload,
    };
  }

  if (!restoreWithoutCallback) return { status: "none" };

  clearPendingDeepLinkState(storage, storageKey);
  return { status: "resumed", state: pending.state, returnPath: pending.returnPath };
}
