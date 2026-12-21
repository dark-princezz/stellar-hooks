/**
 * @file gateCache.ts
 * @description Small in-memory cache for token-gate results with a configurable freshness window.
 * @package stellar-hooks
 * @license MIT
 */

/** Default freshness window for cached gate results (30 seconds). */
export const DEFAULT_GATE_CACHE_TTL_MS = 30_000;

export interface GateCacheOptions {
  /**
   * How long (ms) a cached result stays fresh. `0` disables caching: every lookup is a miss.
   * Default: {@link DEFAULT_GATE_CACHE_TTL_MS}.
   */
  ttlMs?: number;
  /** Maximum number of entries kept; the oldest entry is dropped first. Default: 500. */
  maxEntries?: number;
  /** Clock override, mainly for tests. Default: `Date.now`. */
  now?: () => number;
}

export interface GateCache<T> {
  /** Returns the cached value when it is still fresh, otherwise `undefined`. */
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  delete(key: string): void;
  clear(): void;
  /** Number of entries currently stored (including expired ones not yet evicted). */
  readonly size: number;
}

interface Entry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Create a gate-result cache. Entries older than `ttlMs` are treated as missing, so an
 * access decision is never based on holdings older than the configured window.
 */
export function createGateCache<T>(options: GateCacheOptions = {}): GateCache<T> {
  const ttlMs = Math.max(0, options.ttlMs ?? DEFAULT_GATE_CACHE_TTL_MS);
  const maxEntries = Math.max(1, options.maxEntries ?? 500);
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry<T>>();

  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (now() >= entry.expiresAt) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      if (ttlMs === 0) return;
      entries.delete(key);
      entries.set(key, { value, expiresAt: now() + ttlMs });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    delete(key) {
      entries.delete(key);
    },
    clear() {
      entries.clear();
    },
    get size() {
      return entries.size;
    },
  };
}
