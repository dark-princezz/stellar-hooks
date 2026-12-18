/**
 * @file useHorizonServer.ts
 * @description Hook returning a Horizon server instance for the current
 *   network, honoring the ordered fallback endpoint list (#1330).
 * @package stellar-hooks
 * @license MIT
 */

import { useMemo } from "react";
import { Horizon } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import {
  getOrCreateEndpointPool,
  resolveEndpointList,
} from "../utils/endpoints";
import { getHorizonServer } from "../utils/memoizedServers";

/**
 * Return a configured Horizon server instance for custom queries.
 *
 * The server targets the first healthy endpoint in the network's ordered
 * Horizon endpoint list (primary first, then fallbacks). Endpoints that failed
 * recently are temporarily avoided through the shared endpoint pool, so a new
 * server instance automatically points at the next fallback instead of the
 * primary while its cooldown window is active.
 *
 * Use {@link withEndpointFailover} together with
 * {@link resolveEndpointList} when you need per-request failover for custom
 * Horizon calls.
 *
 * @returns Configured Horizon.Server instance for the current network
 *
 * @example
 * ```tsx
 * const server = useHorizonServer();
 *
 * async function loadAccountOffers(publicKey: string) {
 *   return server.offers().forAccount(publicKey).call();
 * }
 * ```
 */
export function useHorizonServer(): Horizon.Server {
  const { config } = useStellarContext();

  return useMemo(() => {
    const endpoints = resolveEndpointList(config, "horizon");
    const pool = getOrCreateEndpointPool("horizon", endpoints);
    const endpoint = pool.next() ?? endpoints[0] ?? config.horizonUrl;
    return getHorizonServer(endpoint);
  }, [config]);
}
