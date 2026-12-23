/**
 * @file useSorobanServer.ts
 * @description Hook returning a Soroban RPC server instance for the current
 *   network, honoring the ordered fallback endpoint list (#1330).
 * @package stellar-hooks
 * @license MIT
 */

import { rpc } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { createRpcServer } from "../utils/serverFactory";
import type { StellarNetwork } from "../types";
import { resolveNetworkConfig } from "../utils/resolveNetworkConfig";

/**
 * Return a configured Soroban RPC server instance for custom queries.
 *
 * The server targets the first healthy endpoint in the network's ordered RPC
 * endpoint list (primary first, then fallbacks). Endpoints that failed recently
 * are temporarily avoided through the shared endpoint pool, so a fresh server
 * instance points at the next fallback while the primary cools down.
 *
 * @param network - Optional preset network override. `"custom"` uses the
 *   provider's custom config when the provider is on that network.
 * @returns Configured Soroban RPC Server instance
 *
 * @example
 * ```tsx
 * const server = useSorobanServer("mainnet");
 *
 * async function getLedgerInfo() {
 *   return server.getLatestLedger();
 * }
 * ```
 */
export function useSorobanServer(network?: StellarNetwork): rpc.Server {
  const { config: activeConfig } = useStellarContext();
  const config = resolveNetworkConfig(activeConfig, network);
  return createRpcServer(config);
}
