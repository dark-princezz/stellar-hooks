/**
 * @file inflight.ts
 * @description Shared in-flight promise deduplicator. Concurrent callers asking
 *   for the same key share one underlying request instead of each firing their
 *   own network call. Entries are removed as soon as the request settles, or
 *   kept for an optional short TTL after a successful settle.
 * @package stellar-hooks
 * @license MIT
 */

export interface DedupeRequestOptions {
  /**
   * Caller-scoped abort signal. Aborting it rejects only this caller's promise
   * with an `AbortError`; the shared request keeps running for other callers
   * and is aborted only once every signal-bearing caller has aborted.
   */
  signal?: AbortSignal | undefined;
  /**
   * Keep a successful result for this many milliseconds after it settles so
   * callers arriving just after completion reuse it. Rejections are never kept.
   * Default: `0` (entry removed as soon as the request settles).
   */
  ttl?: number | undefined;
}

interface InFlightEntry {
  promise: Promise<unknown>;
  controller: AbortController;
  /** Callers that have not aborted. Callers without a signal never leave. */
  subscribers: number;
  settled: boolean;
  expiresAt: number;
  expiryTimer: ReturnType<typeof setTimeout> | null;
}

const inFlight = new Map<string, InFlightEntry>();

function createAbortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function removeEntry(key: string, entry: InFlightEntry): void {
  if (entry.expiryTimer) clearTimeout(entry.expiryTimer);
  // Only delete if the slot still belongs to this entry; a newer request may
  // have replaced it after this one was aborted or expired.
  if (inFlight.get(key) === entry) inFlight.delete(key);
}

function isReusable(entry: InFlightEntry): boolean {
  if (!entry.settled) return !entry.controller.signal.aborted;
  return Date.now() < entry.expiresAt;
}

function subscribe<T>(key: string, entry: InFlightEntry, signal?: AbortSignal): Promise<T> {
  entry.subscribers += 1;
  const shared = entry.promise as Promise<T>;
  if (!signal) return shared;

  if (signal.aborted) {
    leave(key, entry);
    return Promise.reject(createAbortError());
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      leave(key, entry);
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    shared.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function leave(key: string, entry: InFlightEntry): void {
  entry.subscribers -= 1;
  if (entry.subscribers <= 0 && !entry.settled) {
    entry.controller.abort();
    removeEntry(key, entry);
  }
}

/**
 * Run `fn` once per `key` across all concurrent callers. While a request for
 * `key` is in flight, later callers receive the same promise instead of
 * starting a duplicate request.
 *
 * @param key - Request/query key identifying identical requests (include the network in it)
 * @param fn - Performs the request. Receives a signal that aborts once no caller is waiting.
 * @param options - Per-caller abort signal and optional post-settle TTL
 *
 * @example
 * ```ts
 * const account = await dedupeRequest(
 *   `account:${publicKey}:testnet`,
 *   (signal) => fetch(`${horizonUrl}/accounts/${publicKey}`, { signal }).then((r) => r.json()),
 *   { signal: controller.signal },
 * );
 * ```
 */
export function dedupeRequest<T>(
  key: string,
  fn: (signal: AbortSignal) => Promise<T>,
  options: DedupeRequestOptions = {},
): Promise<T> {
  const { signal, ttl = 0 } = options;

  const existing = inFlight.get(key);
  if (existing) {
    if (isReusable(existing)) return subscribe<T>(key, existing, signal);
    removeEntry(key, existing);
  }

  const controller = new AbortController();
  const entry: InFlightEntry = {
    promise: Promise.resolve(),
    controller,
    subscribers: 0,
    settled: false,
    expiresAt: 0,
    expiryTimer: null,
  };

  // A synchronous throw from `fn` becomes a rejection like any other failure.
  let request: Promise<T>;
  try {
    request = Promise.resolve(fn(controller.signal));
  } catch (error) {
    request = Promise.reject(error);
  }

  entry.promise = request.then(
    (value) => {
      entry.settled = true;
      if (ttl > 0 && inFlight.get(key) === entry) {
        entry.expiresAt = Date.now() + ttl;
        entry.expiryTimer = setTimeout(() => removeEntry(key, entry), ttl);
      } else {
        removeEntry(key, entry);
      }
      return value;
    },
    (error: unknown) => {
      entry.settled = true;
      removeEntry(key, entry);
      throw error;
    },
  );
  // Callers attach their own handlers; avoid an unhandled rejection when every
  // caller has already aborted and nobody is listening.
  entry.promise.catch(() => undefined);

  inFlight.set(key, entry);
  return subscribe<T>(key, entry, signal);
}

/**
 * Number of keys currently tracked (in flight or within their TTL window).
 * Mainly useful for tests and devtools.
 */
export function getInFlightCount(): number {
  return inFlight.size;
}

/**
 * Forget a tracked request by key, or every tracked request if no key is given.
 * Pending requests are not aborted; callers already waiting still receive the
 * result, but new callers start a fresh request.
 */
export function clearInFlight(key?: string): void {
  if (key !== undefined) {
    const entry = inFlight.get(key);
    if (entry) removeEntry(key, entry);
    return;
  }
  for (const [entryKey, entry] of [...inFlight]) removeEntry(entryKey, entry);
}
