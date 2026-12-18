/**
 * @file useSorobanServer.ts
 * @description Hook returning a Soroban RPC server instance for the current
 *   network, honoring the ordered fallback endpoint list (#1330).
 * @package stellar-hooks
 * @license MIT
 */

import { useMemo } from "react";
import { rpc } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { createRpcServer } from "../utils/serverFactory";

/**
 * Return a configured Soroban RPC server instance for custom queries.
 *
 * The server targets the first healthy endpoint in the network's ordered RPC
 * endpoint list (primary first, then fallbacks). Endpoints that failed recently
 * are temporarily avoided through the shared endpoint pool, so a fresh server
 * instance points at the next fallback while the primary cools down.
 *
 * @returns Configured Soroban RPC Server instance for the current network
 *
 * @example
 * ```tsx
 * const server = useSorobanServer();
 *
 * async function getLedgerInfo() {
 *   return server.getLatestLedger();
 * }
 * ```
 */
export function useSorobanServer(): rpc.Server {
  const { config } = useStellarContext();
  return createRpcServer(config);
}
