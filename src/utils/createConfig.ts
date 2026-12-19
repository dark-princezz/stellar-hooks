/**
 * @file createConfig.ts
 * @description Declare networks, wallet connectors, and endpoints in one typed
 *   config object that can be passed to the provider.
 * @package stellar-hooks
 * @license MIT
 */

import type { CreateConfigParameters, StellarConfig, StellarNetwork } from "../types";

export type { CreateConfigParameters, StellarConfig } from "../types";

/** Thrown by {@link createConfig} when the supplied configuration is invalid. */
export class StellarConfigError extends Error {
  constructor(message: string) {
    super(`[stellar-hooks] ${message}`);
    this.name = "StellarConfigError";
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function assertUrl(label: string, value: string | undefined): void {
  if (value !== undefined && !isHttpUrl(value)) {
    throw new StellarConfigError(`${label} must be an absolute http(s) URL, received "${value}".`);
  }
}

function definedEntries<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

/**
 * Build a validated config object for `<StellarProvider config={...}>`.
 *
 * Endpoint overrides (`horizonUrl`, `sorobanRpcUrl`, `networkPassphrase`) take
 * precedence over `customConfig`. A `customConfig` implies
 * `network: "custom"` when `network` is omitted; passing both a preset network
 * and `customConfig` is rejected to avoid silently ignoring one of them.
 *
 * @example
 * ```tsx
 * const config = createConfig({
 *   network: "custom",
 *   customConfig: {
 *     network: "custom",
 *     horizonUrl: "https://horizon.example.com",
 *     sorobanRpcUrl: "https://rpc.example.com",
 *     networkPassphrase: "Example Network ; 2024",
 *   },
 *   walletAdapters: [myWalletAdapter],
 * });
 *
 * <StellarProvider config={config}>
 *   <App />
 * </StellarProvider>;
 * ```
 */
export function createConfig(parameters: CreateConfigParameters = {}): StellarConfig {
  const inferredNetwork: StellarNetwork = parameters.customConfig ? "custom" : "testnet";
  const network = parameters.network ?? inferredNetwork;

  if (parameters.network !== undefined && parameters.network !== "custom" && parameters.customConfig) {
    throw new StellarConfigError(
      `customConfig cannot be combined with network "${parameters.network}". ` +
        `Use network "custom" or remove customConfig.`,
    );
  }

  assertUrl("horizonUrl", parameters.horizonUrl);
  assertUrl("sorobanRpcUrl", parameters.sorobanRpcUrl);
  for (const url of parameters.horizonUrls ?? []) assertUrl("horizonUrls entry", url);
  for (const url of parameters.sorobanRpcUrls ?? []) assertUrl("sorobanRpcUrls entry", url);
  for (const url of parameters.horizonFallbackUrls ?? []) assertUrl("horizonFallbackUrls entry", url);
  for (const url of parameters.sorobanRpcFallbackUrls ?? []) assertUrl("sorobanRpcFallbackUrls entry", url);

  let customConfig = parameters.customConfig;
  if (network === "custom") {
    const horizonUrl = parameters.horizonUrl ?? customConfig?.horizonUrl;
    const sorobanRpcUrl = parameters.sorobanRpcUrl ?? customConfig?.sorobanRpcUrl;
    const networkPassphrase = parameters.networkPassphrase ?? customConfig?.networkPassphrase;

    const missing = [
      horizonUrl ? null : "horizonUrl",
      sorobanRpcUrl ? null : "sorobanRpcUrl",
      networkPassphrase ? null : "networkPassphrase",
    ].filter((field): field is string => field !== null);

    if (missing.length > 0) {
      throw new StellarConfigError(
        `network "custom" requires ${missing.join(", ")}. ` +
          `Pass them directly or through customConfig.`,
      );
    }

    customConfig = definedEntries({
      network: "custom" as const,
      horizonUrl: horizonUrl as string,
      sorobanRpcUrl: sorobanRpcUrl as string,
      networkPassphrase: networkPassphrase as string,
      horizonFallbackUrls: parameters.horizonFallbackUrls ?? customConfig?.horizonFallbackUrls,
      sorobanRpcFallbackUrls:
        parameters.sorobanRpcFallbackUrls ?? customConfig?.sorobanRpcFallbackUrls,
      rpcHeaders: parameters.rpcHeaders ?? customConfig?.rpcHeaders,
      horizonHeaders: parameters.horizonHeaders ?? customConfig?.horizonHeaders,
    });
  }

  return Object.freeze(
    definedEntries({
      ...parameters,
      network,
      customConfig,
    }),
  );
}
