/**
 * @file useIncomingPaymentWatcher.ts
 * @description Watch an account's Horizon operations stream and surface new
 *   incoming payments for merchant-style checkout flows (#918).
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useMemo, useState } from "react";
import { Horizon } from "@stellar/stellar-sdk";
import { useHorizonStream } from "./useHorizonStream";

export interface IncomingPaymentLike {
  id: string;
  type?: string;
  type_i?: number;
  from?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  created_at?: string;
  transaction_hash?: string;
  paging_token?: string;
  [key: string]: unknown;
}

export interface UseIncomingPaymentWatcherOptions {
  /** Account whose incoming payments should be surfaced. */
  accountId?: string;
  /** Whether the watcher is active. Default: true. */
  enabled?: boolean;
  /** Stream cursor to resume from. Defaults to "now". */
  cursor?: string;
  /** Optional filter for a specific asset; native XLM matches via `asset_type=native`. */
  assetCode?: string;
  assetIssuer?: string;
  /** Callback fired for every newly detected incoming payment. */
  onPayment?: (payment: IncomingPaymentLike) => void;
}

export interface UseIncomingPaymentWatcherReturn {
  /** Most recent incoming payments, newest first (capped at 100). */
  payments: IncomingPaymentLike[];
  /** The newest incoming payment, or `null`. */
  latestIncomingPayment: IncomingPaymentLike | null;
  /** Whether the underlying Horizon stream is connected. */
  isConnected: boolean;
  /** Last stream error, or `null`. */
  error: Error | null;
  /** Reconnect the underlying Horizon stream. */
  reconnect: () => void;
  /** Drop all buffered payments. */
  clear: () => void;
}

const MAX_BUFFERED_PAYMENTS = 100;

/**
 * Watch an account's operations stream and surface new incoming payments.
 *
 * Wraps {@link useHorizonStream} for the "operations" resource and filters
 * payment/create-account records whose destination is the watched account.
 *
 * @example
 * ```tsx
 * const { payments, latestIncomingPayment } = useIncomingPaymentWatcher({
 *   accountId: "G...",
 *   onPayment: (p) => playChime(),
 * });
 * ```
 */
export function useIncomingPaymentWatcher(
  options: UseIncomingPaymentWatcherOptions,
): UseIncomingPaymentWatcherReturn {
  const { accountId, enabled = true, cursor = "now", assetCode, assetIssuer, onPayment } = options;
  const [payments, setPayments] = useState<IncomingPaymentLike[]>([]);

  const matchesAsset = useCallback(
    (payment: IncomingPaymentLike) => {
      if (!assetCode && !assetIssuer) return true;
      if (assetCode === "XLM" || assetCode === "native") return payment.asset_type === "native";
      if (assetCode && payment.asset_code !== assetCode) return false;
      if (assetIssuer && payment.asset_issuer !== assetIssuer) return false;
      return true;
    },
    [assetCode, assetIssuer],
  );

  const handleRecord = useCallback(
    (record: Horizon.ServerApi.OperationRecord) => {
      const candidate = record as unknown as IncomingPaymentLike;
      const isPayment =
        candidate.type === "payment" || candidate.type === "create_account" ||
        candidate.type_i === 1 || candidate.type_i === 0;
      const isIncoming = !accountId || candidate.to === accountId || candidate.type === "create_account";
      if (!isPayment || !isIncoming || !matchesAsset(candidate)) return;

      setPayments((prev) => {
        const duplicate = prev.some(
          (p) => p.id === candidate.id || (p.paging_token && p.paging_token === candidate.paging_token),
        );
        if (duplicate) return prev;
        return [candidate, ...prev].slice(0, MAX_BUFFERED_PAYMENTS);
      });
      onPayment?.(candidate);
    },
    [accountId, matchesAsset, onPayment],
  );

  const stream = useHorizonStream<Horizon.ServerApi.OperationRecord>({
    resource: "operations",
    ...(accountId !== undefined && { accountId }),
    cursor,
    enabled: enabled && Boolean(accountId),
    onMessage: handleRecord,
  });

  const latestIncomingPayment = useMemo(() => payments[0] ?? null, [payments]);

  return {
    payments,
    latestIncomingPayment,
    isConnected: stream.isConnected,
    error: stream.error,
    reconnect: stream.reconnect,
    clear: () => setPayments([]),
  };
}
