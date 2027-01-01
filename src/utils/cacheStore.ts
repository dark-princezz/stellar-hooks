/**
 * In-memory TTL cache. Kept apart from utils/index so cacheAdapter can use it
 * without an import cycle.
 */

const cache = new Map<string, { data: unknown; expires: number }>();

export function getCache<T>(key: string): T | null {
  const item = cache.get(key);
  if (!item) return null;
  
  if (Date.now() > item.expires) {
    cache.delete(key);
    return null;
  }
  
  return item.data as T;
}

export function setCache<T>(key: string, data: T, ttl: number): void {
  cache.set(key, { data, expires: Date.now() + ttl });
}

/**
 * Clears a specific cache entry by key, or clears all entries if no key is given.
 *
 * @param key - The cache key to clear. If omitted, the entire cache is cleared.
 *
 * @example
 * ```ts
 * clearCache("account:GAAZI4..."); // clear one entry
 * clearCache();                     // clear everything
 * ```
 */
export function clearCache(key?: string): void {
  if (key !== undefined) {
    cache.delete(key);
  } else {
    cache.clear();
  }
}
