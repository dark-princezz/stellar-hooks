/**
 * @file useFeeStats.ts
 * @description Hook for reading network fee statistics from Horizon `/fee_stats`.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useStellarContext } from "../context";

export interface FeeDistribution {
  max: string;
  min: string;
  mode: string;
  p10: string;
  p20: string;
  p30: string;
  p40: string;
  p50: string;
  p60: string;
  p70: string;
  p80: string;
  p90: string;
  p95: string;
  p99: string;
}

export interface FeeStats {
  lastLedger: string;
  lastLedgerBaseFee: string;
  ledgerCapacityUsage: string;
  feeCharged: FeeDistribution;
  maxFee: FeeDistribution;
}

export interface UseFeeStatsOptions {
  /** Percentile of `maxFee` to recommend. Horizon has no p75, so 75 uses p80. Default: 75 */
  percentile?: 50 | 75 | 95 | 99;
  /** Poll every N ms. 0 disables polling. Default: 0 */
  refetchInterval?: number;
  /** Set false to skip fetching. Default: true */
  enabled?: boolean;
}

export interface UseFeeStatsResult {
  feeStats: FeeStats | null;
  /** Recommended fee in stroops, or `null` before the first successful fetch. */
  recommendedFee: string | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

const PERCENTILE_KEY = { 50: "p50", 75: "p80", 95: "p95", 99: "p99" } as const;

function normalize(raw: Record<string, unknown>): FeeStats {
  return {
    lastLedger: (raw.last_ledger ?? raw.lastLedger) as string,
    lastLedgerBaseFee: (raw.last_ledger_base_fee ?? raw.lastLedgerBaseFee) as string,
    ledgerCapacityUsage: (raw.ledger_capacity_usage ?? raw.ledgerCapacityUsage) as string,
    feeCharged: (raw.fee_charged ?? raw.feeCharged) as FeeDistribution,
    maxFee: (raw.max_fee ?? raw.maxFee) as FeeDistribution,
  };
}

/**
 * Fetch current network fee statistics from the configured Horizon server.
 *
 * @example
 * ```tsx
 * const { recommendedFee, isLoading } = useFeeStats({ percentile: 95 });
 * ```
 */
export function useFeeStats(options: UseFeeStatsOptions = {}): UseFeeStatsResult {
  const { percentile = 75, refetchInterval = 0, enabled = true } = options;
  const { config } = useStellarContext();
  const horizonUrl = config.horizonUrl;

  const [feeStats, setFeeStats] = useState<FeeStats | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const refetch = useCallback(async () => {
    if (!enabled) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch(`${horizonUrl.replace(/\/$/, "")}/fee_stats`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Failed to fetch fee stats: ${response.status}`);
      const next = normalize((await response.json()) as Record<string, unknown>);
      if (!controller.signal.aborted) setFeeStats(next);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err : new Error("Failed to fetch fee stats"));
      }
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [enabled, horizonUrl]);

  useEffect(() => {
    if (!enabled) return;
    void refetch();
    const timer = refetchInterval > 0 ? setInterval(() => void refetch(), refetchInterval) : null;
    return () => {
      if (timer) clearInterval(timer);
      controllerRef.current?.abort();
    };
  }, [enabled, refetch, refetchInterval]);

  return {
    feeStats,
    recommendedFee: feeStats?.maxFee[PERCENTILE_KEY[percentile]] ?? null,
    isLoading,
    error,
    refetch,
  };
}
