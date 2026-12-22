/**
 * @file Gate.tsx
 * @description Component that renders its children only when the token-gate check passes
 *              and shows a fallback otherwise.
 * @package stellar-hooks
 * @license MIT
 */

import React from "react";
import type { StellarPublicKey } from "../types";
import type { AssetDescriptor, UseAssetBalanceOptions } from "../hooks/useAssetBalance";
import { useTokenGate, type UseTokenGateReturn } from "../hooks/useTokenGate";

export interface GateProps {
  /** Account to check, for example `useWallet().publicKey`. */
  publicKey: StellarPublicKey | null | undefined;
  /** Asset the account must hold. */
  asset: AssetDescriptor;
  /** Minimum holding in whole units. Default: any non-zero holding. */
  minAmount?: string;
  /** Extra options passed to the balance lookup (polling, streaming, ...). */
  options?: Omit<UseAssetBalanceOptions, "formatOptions">;
  /**
   * Rendered when the check does not pass (denied or disconnected). May be a node or a function
   * receiving the gate state, e.g. to show the current balance. Default: nothing.
   */
  fallback?: React.ReactNode | ((gate: UseTokenGateReturn) => React.ReactNode);
  /** Rendered while the balance loads. Default: the `fallback`. */
  loading?: React.ReactNode;
  /** Rendered when the balance cannot be read. Default: the `fallback`. */
  error?: React.ReactNode | ((error: Error | null) => React.ReactNode);
  /** Content shown only when the gate passes. */
  children: React.ReactNode;
}

/**
 * Render `children` only when `publicKey` holds at least `minAmount` of `asset`.
 *
 * This hides UI only. Gate sensitive data on the server too (see `verifyGateEligibility`).
 *
 * @example
 * ```tsx
 * <Gate
 *   publicKey={publicKey}
 *   asset={{ code: "USDC", issuer: USDC_ISSUER }}
 *   minAmount="10"
 *   loading={<Spinner />}
 *   fallback={<p>Hold 10 USDC to unlock this section.</p>}
 * >
 *   <MembersArea />
 * </Gate>
 * ```
 */
export function Gate({ publicKey, asset, minAmount, options, fallback = null, loading, error, children }: GateProps) {
  const gate = useTokenGate(publicKey, asset, { ...options, ...(minAmount !== undefined ? { minAmount } : {}) });

  const renderFallback = () => (typeof fallback === "function" ? fallback(gate) : fallback);

  switch (gate.status) {
    case "granted":
      return <>{children}</>;
    case "loading":
      return <>{loading !== undefined ? loading : renderFallback()}</>;
    case "error":
      if (error === undefined) return <>{renderFallback()}</>;
      return <>{typeof error === "function" ? error(gate.error) : error}</>;
    default:
      return <>{renderFallback()}</>;
  }
}
