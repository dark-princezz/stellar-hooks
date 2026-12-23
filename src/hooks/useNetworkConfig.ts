import { useOptionalStellarContext } from "../context";
import type { NetworkConfig, StellarNetwork } from "../types";
import { resolveNetworkConfig } from "../utils/resolveNetworkConfig";

/**
 * Read the full network configuration object from the provider context, or
 * select a preset network for this call without changing the provider.
 *
 * This hook provides direct access to the complete network configuration including
 * network name, passphrase, Horizon URL, and Soroban RPC URL. It's useful when
 * you need the full configuration object rather than individual values.
 *
 * @param network - Optional network override. `"custom"` uses the provider's
 *   active custom config and throws if the provider is not configured for custom.
 * @returns Complete network configuration object
 * @returns {string} returns.network - Network name: "testnet" | "mainnet" | "futurenet" | "custom"
 * @returns {string} returns.networkPassphrase - Network passphrase for transaction signing
 * @returns {string} returns.horizonUrl - Horizon REST API endpoint
 * @returns {string} returns.sorobanRpcUrl - Soroban RPC endpoint
 *
 * @throws {Error} If used outside of StellarProvider context
 *
 * @example
 * ```tsx
 * const config = useNetworkConfig();
 * const mainnetConfig = useNetworkConfig("mainnet");
 *
 * console.log('Current network:', config.network);
 * console.log('Horizon URL:', config.horizonUrl);
 * console.log('RPC URL:', config.sorobanRpcUrl);
 * ```
 */
export function useNetworkConfig(network?: StellarNetwork): NetworkConfig {
  const ctx = useOptionalStellarContext();

  if (!ctx) {
    throw new Error("[stellar-hooks] useNetworkConfig must be used inside <StellarProvider>.");
  }

  return resolveNetworkConfig(ctx.config, network);
}
