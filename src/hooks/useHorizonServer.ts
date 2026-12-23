/**
 * @file useHorizonServer.ts
 * @description Hook returning a Horizon server instance for the current
 *   network, honoring the ordered fallback endpoint list (#1330).
 * @package stellar-hooks
 * @license MIT
 */

import { Horizon } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { createHorizonServer } from "../utils/serverFactory";
import type { StellarNetwork } from "../types";
import { resolveNetworkConfig } from "../utils/resolveNetworkConfig";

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
 * @param network - Optional preset network override. `"custom"` uses the
 *   provider's custom config when the provider is on that network.
 * @returns Configured Horizon.Server instance
 *
 * @example
 * ```tsx
 * const server = useHorizonServer("mainnet");
 *
 * async function loadAccountOffers(publicKey: string) {
 *   return server.offers().forAccount(publicKey).call();
 * }
 * ```
 */
export function useHorizonServer(network?: StellarNetwork): Horizon.Server {
  const { config: activeConfig } = useStellarContext();
  const config = resolveNetworkConfig(activeConfig, network);
  return createHorizonServer(config);
}
