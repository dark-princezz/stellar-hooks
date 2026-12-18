/**
 * @file useOracleHistory.ts
 * @description Hook for paging through historical Soroban oracle contract
 *   events (e.g. published price records) via Soroban RPC `getEvents`.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useState } from "react";
import * as rpc from "@stellar/stellar-sdk/rpc";
import { useStellarContext } from "../context";

export interface OracleHistoryRecord {
  /** Ledger sequence in which the event was emitted. */
  ledger: number;
  /** Raw XDR encoding of the event value, or an empty string when absent. */
  valueXdr: string;
  /** ISO timestamp of the ledger close, when provided by RPC. */
  timestamp: string | null;
}

export interface UseOracleHistoryOptions {
  /** Soroban oracle contract address (C...) whose events to page through. */
  contractId: string;
  /** Ledger sequence to start paging from. Defaults to the latest ledger. */
  startLedger?: number;
  /** Maximum number of records to fetch per page. Default: 100. */
  pageSize?: number;
  /** Soroban RPC URL override. Defaults to the provider's RPC endpoint. */
  rpcUrl?: string;
  /** Whether the hook should fetch automatically on mount. Default: true. */
  enabled?: boolean;
}

export interface UseOracleHistoryReturn {
  /** Records fetched so far, oldest-first across pages. */
  records: OracleHistoryRecord[];
  /** `true` while a page fetch is in flight. */
  loading: boolean;
  /** Most recent fetch error, or `null`. */
  error: Error | null;
  /** Fetch the next page of oracle events. */
  fetchNextPage: () => Promise<void>;
  /** Whether more pages are expected to be available. */
  hasMore: boolean;
}

interface RawEventLike {
  ledger?: number | string;
  ledgerClosedAt?: string;
  value?: { xdr?: string };
}

function toRecord(event: RawEventLike): OracleHistoryRecord {
  return {
    ledger: Number(event.ledger ?? 0),
    valueXdr: event.value?.xdr ?? "",
    timestamp: event.ledgerClosedAt ?? null,
  };
}

/**
 * Page through a Soroban oracle contract's emitted events via Soroban RPC.
 *
 * Records are mapped from `getEvents` responses; the raw event value XDR is
 * preserved in `valueXdr` so consumers can decode the published price with the
 * contract's own ABI.
 *
 * @example
 * ```tsx
 * const { records, loading, fetchNextPage, hasMore } = useOracleHistory({
 *   contractId: "CA7QY...",
 *   pageSize: 50,
 * });
 * ```
 */
export function useOracleHistory({
  contractId,
  startLedger,
  pageSize = 100,
  rpcUrl,
  enabled = true,
}: UseOracleHistoryOptions): UseOracleHistoryReturn {
  const { config } = useStellarContext();
  const [records, setRecords] = useState<OracleHistoryRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [cursor, setCursor] = useState<number | null>(startLedger ?? null);
  const [hasMore, setHasMore] = useState(true);

  const fetchNextPage = useCallback(async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    setError(null);
    try {
      const server = new rpc.Server(rpcUrl ?? config.sorobanRpcUrl);
      const response = await server.getEvents({
        ...(cursor !== null && { startLedger: cursor }),
        limit: pageSize,
        filters: [{ type: "contract", contractIds: [contractId] }],
      });
      const events = (response.events ?? []) as unknown as RawEventLike[];
      const fetched = events.map(toRecord);
      setRecords((prev) => [...prev, ...fetched]);
      setHasMore(fetched.length >= pageSize);
      setCursor(response.latestLedger > 0 ? response.latestLedger : null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setHasMore(false);
    } finally {
      setLoading(false);
    }
  }, [contractId, config.sorobanRpcUrl, cursor, hasMore, loading, pageSize, rpcUrl]);

  useEffect(() => {
    if (!enabled) return;
    void fetchNextPage();
    // Fetch the first page once per contract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId, enabled]);

  return {
    records,
    loading,
    error,
    fetchNextPage,
    hasMore,
  };
}
