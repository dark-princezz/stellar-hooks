/**
 * @file useAssetBalance.ts
 * @description Hook for fetching and streaming balance of a specific asset for an account.
 * @package stellar-hooks
 * @license MIT
 */

import { useEffect, useState, useMemo, useCallback } from "react";
import { Horizon } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { useStellarAccount, type UseStellarAccountOptions } from "./useStellarAccount";
import type { StellarBalance, StellarPublicKey } from "../types";
import { parseAccountResponse, validatePublicKey } from "../utils";

import { formatAssetAmount, type FormatAssetAmountOptions } from "../utils/formatAmount";
import { createHorizonServer } from "../utils/serverFactory";
import { resolveNetworkConfig } from "../utils/resolveNetworkConfig";

export type AssetDescriptor = { code: string; issuer: string } | "native";

export interface UseAssetBalanceOptions extends UseStellarAccountOptions {
  /** Enable live updates via SSE streaming from Horizon account stream. Default: false */
  stream?: boolean;
  /** Optional locale-aware amount formatting options */
  formatOptions?: FormatAssetAmountOptions;
}

export interface UseAssetBalanceReturn {
  balance: StellarBalance | null;
  /** Formatted balance string per specified locale and options, or null if balance is unavailable */
  formattedBalance: string | null;
  /** Helper to format any amount or the current asset balance with optional overrides */
  formatAmount: (amount?: string | number | StellarBalance | null, options?: FormatAssetAmountOptions) => string;
  isLoading: boolean;
  error: Error | null;
  isStreaming: boolean;
  refetch?: () => Promise<void>;
}

/**
 * Return the balance of a specific asset (native or issued) for a given account,
 * with optional live updates via streaming.
 *
 * @example
 * ```tsx
 * // Query native XLM balance
 * const { balance, formattedBalance, isLoading } = useAssetBalance(
 *   publicKey,
 *   "native"
 * );
 *
 * // Query issued asset balance
 * const { balance: usdcBalance } = useAssetBalance(publicKey, {
 *   code: "USDC",
 *   issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
 * });
 * ```
 *
 * @see [Quick Start Guide](/guide/quick-start)
 * @see [Provider Setup Guide](/guide/provider)
 */
export function useAssetBalance(
  publicKey: StellarPublicKey | null | undefined,
  asset: AssetDescriptor,
  options?: UseAssetBalanceOptions
): UseAssetBalanceReturn {
  const { stream = false, ...accountOptions } = options ?? {};
  const { config: activeConfig } = useStellarContext();
  const config = resolveNetworkConfig(activeConfig, accountOptions.network);
  const { data, isLoading, error, refetch } = useStellarAccount(publicKey, accountOptions);

  const [streamedBalance, setStreamedBalance] = useState<StellarBalance | null>(null);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);

  const assetCode = typeof asset === "object" ? asset.code : null;
  const assetIssuer = typeof asset === "object" ? asset.issuer : null;

  const initialBalance = useMemo(() => {
    return (
      (data?.balances ?? []).find((b) => {
        if (asset === "native") return b.isNative;
        return b.assetCode === assetCode && b.assetIssuer === assetIssuer;
      }) ?? null
    );
  }, [data?.balances, asset, assetCode, assetIssuer]);

  useEffect(() => {
    if (!stream || !publicKey) {
      setIsStreaming(false);
      setStreamedBalance(null);
      return;
    }

    let isCancelled = false;
    let closeStream: (() => void) | undefined;

    try {
      validatePublicKey(publicKey);
      const server = createHorizonServer(config);

      closeStream = server
        .accounts()
        .accountId(publicKey)
        .stream({
          onmessage: (accountRecord: Horizon.ServerApi.AccountRecord) => {
            if (isCancelled) return;
            const parsedAccount = parseAccountResponse(accountRecord as unknown as Parameters<typeof parseAccountResponse>[0]);
            const found =
              parsedAccount.balances.find((b) => {
                if (asset === "native") return b.isNative;
                return b.assetCode === assetCode && b.assetIssuer === assetIssuer;
              }) ?? null;

            setStreamedBalance(found);
            setIsStreaming(true);
          },
          onerror: () => {
            if (isCancelled) return;
            setIsStreaming(false);
          },
        });

      setIsStreaming(true);
    } catch {
      if (!isCancelled) {
        setIsStreaming(false);
      }
    }

    return () => {
      isCancelled = true;
      if (typeof closeStream === "function") {
        try {
          closeStream();
        } catch {
          // ignore stream cleanup error
        }
      }
      setIsStreaming(false);
    };
  }, [stream, publicKey, config.horizonUrl, config.horizonHeaders, asset, assetCode, assetIssuer]);

  const balance = streamedBalance !== null ? streamedBalance : initialBalance;

  const formatAmount = useCallback(
    (amount?: string | number | StellarBalance | null, opts?: FormatAssetAmountOptions) => {
      const target = amount !== undefined ? amount : balance;
      return formatAssetAmount(target, { ...options?.formatOptions, ...opts });
    },
    [balance, options?.formatOptions]
  );

  const formattedBalance = useMemo(() => {
    return balance ? formatAmount(balance) : null;
  }, [balance, formatAmount]);

  return {
    balance,
    formattedBalance,
    formatAmount,
    isLoading,
    error,
    isStreaming,
    refetch,
  };
}
