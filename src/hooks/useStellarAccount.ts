/**
 * @file useStellarAccount.ts
 * @description Hook for fetching a single Stellar account from Horizon.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useMemo, useRef } from "react";
import { getHorizonServer } from "../utils/memoizedServers";
import { useStellarContext } from "../context";
import type { StellarAccountData, StellarNetwork, StellarPublicKey } from "../types";
import { parseAccountResponse, validatePublicKey } from "../utils";
import { useStellarQuery } from "./useStellarQuery";
import { resolveNetworkConfig } from "../utils/resolveNetworkConfig";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface UseStellarAccountOptions {
  /** Read from this preset network without changing the provider's active network. */
  network?: StellarNetwork;
  /** Whether the query is enabled. Defaults to true. */
  enabled?: boolean;
  /** Polling interval in milliseconds. If 0, polling is disabled. Defaults to 0. */
  refetchInterval?: number;
  /**
   * When true (default), concurrent duplicate requests are suppressed — if a fetch
   * is already in-flight when the next poll fires, that poll tick is skipped.
   * Set to false to allow overlapping requests.
   */
  deduplicate?: boolean;
  /**
   * Delay in milliseconds before the initial fetch fires when the component
   * mounts or the `publicKey` changes. When > 0, rapid `publicKey` switches
   * within the window are coalesced — only the final key triggers a request.
   * Polling-interval ticks are NOT debounced.
   * Default: 0 (no debounce — backward compatible).
   */
  debounceDelay?: number;
  /**
   * When provided, account data is stored in (and served from) the shared
   * module-level in-memory cache under this key.  Absent = caching disabled.
   *
   * @example "account:GAAZI4..."
   */
  cacheKey?: string;
  /**
   * Time-to-live for the cached entry in milliseconds.
   * Only meaningful when `cacheKey` is set. Defaults to 5000 ms.
   */
  cacheTtl?: number;
}

export interface UseStellarAccountReturn {
  /** The parsed account data. Matches 'account' in issue #63. */
  account: StellarAccountData | null;
  /** Alias for account, maintained for backward compatibility. */
  data: StellarAccountData | null;
  isLoading: boolean;
  isRefetching: boolean;
  error: Error | null;
  /** Timestamp of the last successful fetch. */
  lastFetchedAt: Date | null;
  /** Manually trigger a refetch of the account data. */
  refetch: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Fetch and optionally poll a single Stellar account from Horizon.
 *
 * This hook retrieves full account information including balances, sequence number,
 * subentries, and other account details from the Stellar Horizon API. It supports
 * polling for real-time updates and optional caching.
 *
 * For multi-account lookups (e.g. fetching several signers or a multisig roster
 * in parallel), see {@link useStellarAccounts}.
 *
 * @param publicKey - Stellar public key (G…) to look up. Pass null/undefined to suspend the fetch
 * @param options - Configuration options for the hook
 * @param options.enabled - Whether the query is enabled (default: true)
 * @param options.refetchInterval - Polling interval in milliseconds, 0 = disabled (default: 0)
 * @param options.deduplicate - Suppress concurrent duplicate requests (default: true)
 * @param options.debounceDelay - Delay before initial fetch for rapid publicKey changes (default: 0)
 * @param options.cacheKey - Storage key for module-level in-memory cache (default: none)
 * @param options.cacheTtl - Time-to-live for cached entries in milliseconds (default: 5000)
 * @param options.network - Optional preset network override for this read
 *
 * @returns Object containing account data and query state
 * @returns {StellarAccountData|null} returns.account - The parsed account data
 * @returns {StellarAccountData|null} returns.data - Alias for account (backward compatibility)
 * @returns {boolean} returns.isLoading - True during initial fetch
 * @returns {boolean} returns.isRefetching - True during refetch/polling
 * @returns {Error|null} returns.error - Any error from the fetch
 * @returns {Date|null} returns.lastFetchedAt - Timestamp of last successful fetch
 * @returns {function} returns.refetch - Manually trigger a refetch
 *
 * @example
 * ```tsx
 * const { account, isLoading, error, refetch, lastFetchedAt } = useStellarAccount(
 *   "GAAZI4...",
 *   { refetchInterval: 10_000, network: "mainnet" },
 * );
 *
 * if (isLoading) return <Spinner />;
 * if (error) return <ErrorBanner error={error} />;
 * if (!account) return <EmptyState />;
 *
 * return <div>Balance: {account.balances[0].balance}</div>;
 * ```
 *
 * @example
 * ```tsx
 * // Poll for account changes every 5 seconds
 * const { account } = useStellarAccount("G...", { refetchInterval: 5000 });
 * ```
 */
export function useStellarAccount(
  publicKey: StellarPublicKey | null | undefined,
  options: UseStellarAccountOptions = {},
): UseStellarAccountReturn {
  const {
    enabled = true,
    refetchInterval = 0,
    deduplicate = true,
    debounceDelay = 0,
    cacheKey,
    cacheTtl,
    network,
  } = options;
  const { config: activeConfig } = useStellarContext();
  const config = resolveNetworkConfig(activeConfig, network);

  const fetchAccount = useCallback(async (_signal?: AbortSignal): Promise<StellarAccountData | null> => {
    if (!publicKey) return null;
    validatePublicKey(publicKey);
    const server = getHorizonServer(config.horizonUrl, config.horizonHeaders);
    const rawAccount = await server.loadAccount(publicKey);
    return parseAccountResponse(rawAccount);
  }, [publicKey, config.horizonUrl, config.horizonHeaders]);

  const state = useStellarQuery<StellarAccountData | null>(fetchAccount, {
    enabled: enabled && Boolean(publicKey),
    refetchInterval,
    deduplicate,
    initialData: null,
    debugLabel: "useStellarAccount",
    debounceDelay,
    ...(cacheKey !== undefined && {
      cacheKey: network === undefined ? cacheKey : `${network}:${config.horizonUrl}:${cacheKey}`,
    }),
    ...(cacheTtl !== undefined && { cacheTtl }),
  });

  return useMemo(
    () => ({
      account: state.data,
      data: state.data,
      isLoading: state.isLoading,
      isRefetching: state.isRefetching,
      error: state.error,
      lastFetchedAt: state.lastFetchedAt,
      refetch: state.refetch,
    }),
    [
      state.data,
      state.isLoading,
      state.isRefetching,
      state.error,
      state.lastFetchedAt,
      state.refetch,
    ],
  );
}

/**
 * React Suspense-compatible variant of {@link useStellarAccount}.
 * Throws a Promise during data fetching for `<Suspense>` boundaries
 * and throws Errors for `<ErrorBoundary>` boundaries.
 */
export function useSuspenseStellarAccount(
  publicKey: StellarPublicKey | null | undefined,
  options: UseStellarAccountOptions = {},
): UseStellarAccountReturn {
  const state = useStellarAccount(publicKey, options);
  const promiseRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);

  if (!promiseRef.current) {
    let resolveFn!: () => void;
    const promise = new Promise<void>((resolve) => {
      resolveFn = resolve;
    });
    promiseRef.current = { promise, resolve: resolveFn };
  }

  useEffect(() => {
    if (!state.isLoading && promiseRef.current) {
      promiseRef.current.resolve();
      promiseRef.current = null;
    }
  }, [state.isLoading]);

  if ((options.enabled ?? true) && Boolean(publicKey)) {
    if (state.error) {
      throw state.error;
    }
    if (state.isLoading && state.data === null && promiseRef.current) {
      throw promiseRef.current.promise;
    }
  }

  return state;
}
