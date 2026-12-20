/**
 * @file useAssetMetadata.ts
 * @description SWR hook for fetching asset metadata.
 * @package @stellar-hooks/swr
 * @license MIT
 */

import { useMemo } from "react";
import { useStellarAccount } from "./useStellarAccount";
import { useStellarToml, type StellarTomlData } from "./useStellarToml";

export interface AssetMetadata {
  code?: string;
  issuer?: string;
  name?: string;
  desc?: string;
  image?: string;
  [key: string]: any;
}

export interface UseAssetMetadataSWROptions {
  /**
   * Whether the lookup is enabled. Defaults to `false` because resolving
   * asset metadata contacts the issuer's third-party `stellar.toml` server,
   * which reveals which asset addresses the user is viewing.
   */
  enabled?: boolean;
}

/**
 * Resolves asset issuer info via stellar.toml, powered by SWR.
 *
 * Composes `useStellarAccount` (SWR) and `useStellarToml` (SWR) to fetch the
 * issuer's home_domain and metadata. Both layers benefit from SWR caching.
 *
 * @example
 * ```tsx
 * const { metadata, isLoading, error } = useAssetMetadata("USDC", "GISSUER...", { enabled: true });
 * ```
 */
export function useAssetMetadata(
  assetCode: string | null | undefined,
  assetIssuer: string | null | undefined,
  options: UseAssetMetadataSWROptions = {}
) {
  const { enabled = false } = options;

  const {
    data: accountData,
    isLoading: isAccountLoading,
    error: accountError,
  } = useStellarAccount(assetIssuer, { enabled: Boolean(enabled && assetIssuer) });

  const homeDomain = accountData?.raw?.home_domain;

  const {
    data: tomlData,
    isLoading: isTomlLoading,
    error: tomlError,
  } = useStellarToml(homeDomain, { enabled: Boolean(enabled && homeDomain) });

  const metadata = useMemo<AssetMetadata | null>(() => {
    if (!tomlData || !tomlData.CURRENCIES || !assetCode || !assetIssuer)
      return null;

    return (
      tomlData.CURRENCIES.find(
        (c) => c.code === assetCode && c.issuer === assetIssuer
      ) ?? null
    );
  }, [tomlData, assetCode, assetIssuer]);

  return {
    metadata,
    isLoading: isAccountLoading || isTomlLoading,
    error: accountError ?? tomlError,
  };
}
