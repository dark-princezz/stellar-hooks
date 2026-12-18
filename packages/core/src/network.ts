/**
 * @file network.ts
 * @description Stellar network configuration constants and types.
 *
 * This module is intentionally framework-agnostic: no React, no browser APIs.
 * It can be imported from Node.js scripts, Vue/Svelte bindings, or any other
 * environment that needs Stellar network presets.
 *
 * @package @stellar-hooks/core
 * @license MIT
 */

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * Identifies the Stellar network to connect to.
 */
export type StellarNetwork = "mainnet" | "testnet" | "futurenet" | "custom";

/**
 * Network configuration for a non-custom (preset) network.
 */
export interface PresetNetworkConfig {
  /** The preset network identifier. */
  network: Exclude<StellarNetwork, "custom">;
  /** Horizon REST API endpoint URL for this network. */
  horizonUrl: string;
  /**
   * Ordered Horizon fallback URLs tried (primary first) when the primary
   * Horizon endpoint fails or times out. Presets ship an empty list.
   */
  horizonFallbackUrls?: readonly string[] | undefined;
  /** Soroban RPC endpoint URL for contract simulation and submission. */
  sorobanRpcUrl: string;
  /**
   * Ordered Soroban RPC fallback URLs tried (primary first) when the primary
   * RPC endpoint fails or times out. Presets ship an empty list.
   */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /** Stellar network passphrase used when signing transactions. */
  networkPassphrase: string;
}

/**
 * Configuration for a private or self-hosted Stellar network.
 *
 * @example
 * ```ts
 * const config: CustomNetworkConfig = {
 *   network: "custom",
 *   horizonUrl: "https://my-horizon.example.com",
 *   sorobanRpcUrl: "https://my-rpc.example.com",
 *   networkPassphrase: "My Network ; 2024",
 * };
 * ```
 */
export interface CustomNetworkConfig {
  network: "custom";
  /** Horizon REST API base URL for this network. */
  horizonUrl: string;
  /** Ordered Horizon fallback URLs tried (primary first) on failure/timeout. */
  horizonFallbackUrls?: readonly string[] | undefined;
  /** Soroban RPC endpoint for contract simulation and submission. */
  sorobanRpcUrl: string;
  /** Ordered Soroban RPC fallback URLs tried (primary first) on failure/timeout. */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /** Network passphrase used when signing transactions. */
  networkPassphrase: string;
}

/**
 * Union of preset or custom network configuration.
 */
export type NetworkConfig = PresetNetworkConfig | CustomNetworkConfig;

// ─── Built-in presets ─────────────────────────────────────────────────────────

/**
 * Built-in network presets for the three public Stellar networks.
 *
 * @example
 * ```ts
 * import { NETWORK_CONFIGS } from "@stellar-hooks/core/network";
 *
 * const { horizonUrl } = NETWORK_CONFIGS.mainnet;
 * ```
 */
export const NETWORK_CONFIGS = {
  testnet: {
    network: "testnet" as const,
    horizonUrl: "https://horizon-testnet.stellar.org",
    horizonFallbackUrls: [] as readonly string[],
    sorobanRpcUrl: "https://soroban-testnet.stellar.org",
    sorobanRpcFallbackUrls: [] as readonly string[],
    networkPassphrase: "Test SDF Network ; September 2015",
  },
  mainnet: {
    network: "mainnet" as const,
    horizonUrl: "https://horizon.stellar.org",
    horizonFallbackUrls: [] as readonly string[],
    sorobanRpcUrl: "https://mainnet.sorobanrpc.com",
    sorobanRpcFallbackUrls: [] as readonly string[],
    networkPassphrase: "Public Global Stellar Network ; September 2015",
  },
  futurenet: {
    network: "futurenet" as const,
    horizonUrl: "https://horizon-futurenet.stellar.org",
    horizonFallbackUrls: [] as readonly string[],
    sorobanRpcUrl: "https://rpc-futurenet.stellar.org",
    sorobanRpcFallbackUrls: [] as readonly string[],
    networkPassphrase: "Test SDF Future Network ; October 2022",
  },
} satisfies Record<Exclude<StellarNetwork, "custom">, PresetNetworkConfig>;

/** Endpoint kinds that support ordered fallback lists. */
export type EndpointKind = "horizon" | "sorobanRpc";

/** Minimal network config shape consumed by `resolveEndpointList`. */
export interface EndpointConfigSource {
  horizonUrl: string;
  sorobanRpcUrl: string;
  horizonFallbackUrls?: readonly string[] | undefined;
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
}

/**
 * Resolve the ordered endpoint list for a network and endpoint kind: the
 * primary URL first, then the configured fallbacks in order. Duplicates and
 * blank entries are dropped.
 *
 * @example
 * ```ts
 * import { NETWORK_CONFIGS, resolveEndpointList } from "@stellar-hooks/core/network";
 *
 * const horizonEndpoints = resolveEndpointList(NETWORK_CONFIGS.mainnet, "horizon");
 * ```
 */
export function resolveEndpointList(
  config: EndpointConfigSource,
  kind: EndpointKind,
): string[] {
  const primary = kind === "horizon" ? config.horizonUrl : config.sorobanRpcUrl;
  const fallbacks =
    kind === "horizon" ? config.horizonFallbackUrls : config.sorobanRpcFallbackUrls;

  const ordered: string[] = [];
  for (const url of [primary, ...(fallbacks ?? [])]) {
    const trimmed = typeof url === "string" ? url.trim() : "";
    if (trimmed && !ordered.includes(trimmed)) ordered.push(trimmed);
  }
  return ordered;
}

/**
 * Resolves a `StellarNetwork` identifier to a `NetworkConfig`.
 * For `"custom"` you must provide the `customConfig` argument.
 *
 * @throws {Error} If `network === "custom"` and no `customConfig` is provided.
 */
export function resolveNetworkConfig(
  network: StellarNetwork,
  customConfig?: CustomNetworkConfig,
): NetworkConfig {
  if (network === "custom") {
    if (!customConfig) {
      throw new Error(
        '[stellar-hooks/core] network is "custom" but no customConfig was provided.',
      );
    }
    return customConfig;
  }
  return NETWORK_CONFIGS[network];
}
