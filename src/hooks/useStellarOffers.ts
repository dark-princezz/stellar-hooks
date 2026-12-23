/**
 * @file useStellarOffers.ts
 * @description Hook for fetching open offers for a Stellar account.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Horizon } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { validatePublicKey } from "../utils";
import { createHorizonServer } from "../utils/serverFactory";
import { resolveNetworkConfig } from "../utils/resolveNetworkConfig";
import type { StellarNetwork } from "../types";

export interface UseStellarOffersOptions {
  /** Read from this preset network without changing the provider's active network. */
  network?: StellarNetwork;
  enabled?: boolean;
  refetchInterval?: number;
}

/**
 * @example
 * ```tsx
 * const {
 *   offers,        // Horizon.ServerApi.OfferRecord[] — open buy/sell offers
 *   isLoading,     // boolean
 *   error,         // Error | null
 *   lastFetchedAt, // Date | null
 *   refetch,       // () => Promise<void>
 * } = useStellarOffers("G...", { refetchInterval: 10_000 });
 *
 * // Each offer: { id, selling, buying, amount, price, seller, ... }
 * ```
 */
export interface UseStellarOffersReturn {
  offers: Horizon.ServerApi.OfferRecord[];
  isLoading: boolean;
  error: Error | null;
  lastFetchedAt: Date | null;
  refetch: () => Promise<void>;
}

/**
 * Fetches open buy/sell offers from Horizon for a given account.
 *
 * @param publicKey - Stellar account public key (G...) to fetch offers for
 * @param options - Configuration options for the query
 * @param options.network - Optional preset network override for this read
 * @param options.enabled - Whether the hook should fetch (default: true)
 * @param options.refetchInterval - Polling interval in milliseconds, 0 = disabled (default: 0)
 *
 * @returns Object containing offer data and query state
 * @returns {Horizon.ServerApi.OfferRecord[]} returns.offers - Array of open buy/sell offers
 * @returns {boolean} returns.isLoading - True during initial fetch
 * @returns {Error|null} returns.error - Any error from the fetch
 * @returns {Date|null} returns.lastFetchedAt - Timestamp of last successful fetch
 * @returns {function} returns.refetch - Manually trigger a refetch
 *
 * @example
 * ```tsx
 * const {
 *   offers,        // Horizon.ServerApi.OfferRecord[] — open buy/sell offers
 *   isLoading,     // boolean
 *   error,         // Error | null
 *   lastFetchedAt, // Date | null
 *   refetch,       // () => Promise<void>
 * } = useStellarOffers("G...", { refetchInterval: 10_000 });
 *
 * // Each offer: { id, selling, buying, amount, price, seller, ... }
 * ```
 */
export function useStellarOffers(
  publicKey: string | null | undefined,
  options?: UseStellarOffersOptions
): UseStellarOffersReturn {
  const { enabled = true, refetchInterval = 0, network } = options || {};
  const { config: activeConfig } = useStellarContext();
  const config = resolveNetworkConfig(activeConfig, network);

  const [offers, setOffers] = useState<Horizon.ServerApi.OfferRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<Date | null>(null);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fetchIdRef = useRef(0);

  const refetch = useCallback(async () => {
    if (!publicKey) return;

    const id = ++fetchIdRef.current;

    setIsLoading(true);
    setError(null);

    try {
      validatePublicKey(publicKey);
      const server = createHorizonServer(config);
      const response = await server.offers().forAccount(publicKey).call();
      if (id !== fetchIdRef.current) return;
      setOffers(response.records);
      setLastFetchedAt(new Date());
    } catch (err) {
      if (id === fetchIdRef.current) {
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      if (id === fetchIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [publicKey, config.horizonUrl, config.horizonHeaders]);

  useEffect(() => {
    if (!enabled || !publicKey) return;

    refetch();

    if (refetchInterval > 0) {
      intervalRef.current = setInterval(refetch, refetchInterval);
    }

    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      fetchIdRef.current += 1;
    };
  }, [enabled, publicKey, refetch, refetchInterval]);

  return {
    offers,
    isLoading,
    error,
    lastFetchedAt,
    refetch,
  };
}