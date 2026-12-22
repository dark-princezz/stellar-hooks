/**
 * @file useTokenGate.ts
 * @description Hook that checks whether an account holds at least a required amount of an asset,
 *              for client-side access control (hide/show UI).
 * @package stellar-hooks
 * @license MIT
 */

import { useMemo } from "react";
import type { StellarPublicKey } from "../types";
import { useAssetBalance, type AssetDescriptor, type UseAssetBalanceOptions } from "./useAssetBalance";

export type TokenGateStatus =
  /** No account was provided (for example the wallet is not connected). */
  | "disconnected"
  /** The balance is still loading. */
  | "loading"
  /** The account holds at least the required amount. */
  | "granted"
  /** The account holds less than the required amount, or none of the asset. */
  | "denied"
  /** The balance could not be read. */
  | "error";

export interface UseTokenGateOptions extends UseAssetBalanceOptions {
  /**
   * Minimum holding required, in whole units (e.g. `"10"` or `"0.5"`).
   * Default: `"0.0000001"`, meaning any non-zero holding.
   */
  minAmount?: string;
}

export interface UseTokenGateReturn {
  status: TokenGateStatus;
  /** True only when `status` is `"granted"`. */
  hasAccess: boolean;
  /** Current balance of the asset ("0" when the account has no line for it), or null while unknown. */
  balance: string | null;
  /** The required minimum, as passed in. */
  required: string;
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

const STROOPS = 10_000_000n;

/** Parse a whole-unit decimal string (up to 7 places) into stroops, or null if malformed. */
function toStroops(value: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(value.trim());
  if (!match) return null;
  return BigInt(match[1]!) * STROOPS + BigInt((match[2] ?? "").padEnd(7, "0") || "0");
}

/**
 * Check whether `publicKey` holds at least `minAmount` of `asset`.
 *
 * This is a client-side convenience for showing or hiding UI. It can be bypassed, so recheck on the
 * server (see `verifyGateEligibility`) before returning anything sensitive.
 *
 * @example
 * ```tsx
 * const { publicKey } = useWallet();
 * const { hasAccess, status, balance } = useTokenGate(
 *   publicKey,
 *   { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
 *   { minAmount: "10" }
 * );
 *
 * if (status === "loading") return <Spinner />;
 * return hasAccess ? <Members /> : <p>Hold 10 USDC to unlock this page (you have {balance ?? "0"}).</p>;
 * ```
 */
export function useTokenGate(
  publicKey: StellarPublicKey | null | undefined,
  asset: AssetDescriptor,
  options?: UseTokenGateOptions
): UseTokenGateReturn {
  const { minAmount = "0.0000001", ...balanceOptions } = options ?? {};
  const { balance, isLoading, error, refetch } = useAssetBalance(publicKey, asset, balanceOptions);

  const required = useMemo(() => toStroops(minAmount), [minAmount]);

  return useMemo<UseTokenGateReturn>(() => {
    const refetchFn = refetch ?? (async () => {});
    const base = { required: minAmount, isLoading, error, refetch: refetchFn };

    if (!publicKey) return { ...base, status: "disconnected", hasAccess: false, balance: null, isLoading: false };
    if (required === null) {
      return {
        ...base,
        status: "error",
        hasAccess: false,
        balance: null,
        error: new Error(`Invalid minAmount "${minAmount}": expected a non-negative amount with up to 7 decimals`),
      };
    }
    if (error) return { ...base, status: "error", hasAccess: false, balance: null };
    if (isLoading && !balance) return { ...base, status: "loading", hasAccess: false, balance: null };

    const held = balance ? toStroops(balance.balance) : 0n;
    const granted = held !== null && held >= required;
    return {
      ...base,
      status: granted ? "granted" : "denied",
      hasAccess: granted,
      balance: balance ? balance.balance : "0",
    };
  }, [publicKey, required, minAmount, balance, isLoading, error, refetch]);
}
