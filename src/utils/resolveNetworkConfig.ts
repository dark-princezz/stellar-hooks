import { NETWORK_CONFIGS } from "../types";
import type { NetworkConfig, StellarNetwork } from "../types";

export function resolveNetworkConfig(
  currentConfig: NetworkConfig,
  network?: StellarNetwork,
): NetworkConfig {
  if (network === undefined || network === currentConfig.network) {
    return currentConfig;
  }

  if (network === "custom") {
    throw new Error(
      "[stellar-hooks] A custom network override requires the active provider to use a custom network.",
    );
  }

  return NETWORK_CONFIGS[network];
}
