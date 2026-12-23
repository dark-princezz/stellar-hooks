/**
 * @file createNetworkClient.ts
 * @description Factory for per-network client objects.  Multiple clients may
 *   coexist in the same app so that testnet and mainnet data can be shown
 *   side by side.
 * @package stellar-hooks
 * @license MIT
 */

import type { NetworkClient, StellarNetwork } from "../types";
import { createConfig } from "./createConfig";
import type { CreateConfigParameters } from "../types";

export type { NetworkClient } from "../types";
export { StellarConfigError } from "./createConfig";

let _clientCounter = 0;

/**
 * Create a named, immutable config object for one Stellar network.
 *
 * Pass one or more clients to `<NetworkClientProvider>` to let hooks in each
 * subtree use a different network.  Using multiple providers with different
 * clients is the primary way to show testnet and mainnet data side by side.
 *
 * The `config` passed here mirrors the props accepted by `createConfig` /
 * `<StellarProvider>`.  Calls `createConfig` internally, so all validation
 * (URL format, required fields for custom networks, etc.) applies.
 *
 * @throws {StellarConfigError} When the config is invalid (same errors as `createConfig`).
 *
 * @example
 * ```tsx
 * // Create one client per network
 * const mainnet = createNetworkClient({ network: "mainnet" });
 * const testnet = createNetworkClient({ network: "testnet" });
 *
 * // Render testnet and mainnet balances side by side
 * function App() {
 *   return (
 *     <>
 *       <NetworkClientProvider client={mainnet}>
 *         <MainnetPanel />
 *       </NetworkClientProvider>
 *       <NetworkClientProvider client={testnet}>
 *         <TestnetPanel />
 *       </NetworkClientProvider>
 *     </>
 *   );
 * }
 * ```
 *
 * @example
 * ```tsx
 * // Custom network client
 * const staging = createNetworkClient({
 *   network: "custom",
 *   customConfig: {
 *     network: "custom",
 *     horizonUrl: "https://horizon.staging.example.com",
 *     sorobanRpcUrl: "https://rpc.staging.example.com",
 *     networkPassphrase: "Staging Network ; 2024",
 *   },
 * });
 * ```
 */
export function createNetworkClient(
  parameters: CreateConfigParameters = {},
): NetworkClient {
  const config = createConfig(parameters);
  const network: StellarNetwork = config.network;
  const clientKey = `${network}:${++_clientCounter}`;

  return Object.freeze<NetworkClient>({
    clientKey,
    network,
    config,
  });
}
