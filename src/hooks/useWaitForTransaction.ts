/**
 * @file useWaitForTransaction.ts
 * @description Hook that waits for a submitted transaction to reach a final status.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTransactionStatus } from "./useTransactionStatus";
import type { StellarTxHash } from "../types";
import { asTxHash } from "../types";
import { ErrorCode } from "../utils/errors";

// ─── Types ────────────────────────────────────────────────────────────────────

/** Final-or-pending status of a submitted transaction. */
export type WaitForTransactionStatus = "idle" | "pending" | "success" | "failed";

/** The confirmed transaction result returned when `status` is `"success"`. */
export interface WaitForTransactionResult {
  /** Transaction hash. */
  hash: StellarTxHash;
  /** Ledger sequence in which the transaction was confirmed, if reported. */
  ledger: number | null;
  /** Base64 XDR of the transaction result, if reported. */
  resultXdr: string | null;
}

/** A typed failure for a transaction that failed or timed out. */
export interface TransactionFailure {
  /**
   * `TRANSACTION_FAILED` when the network reports a failed transaction,
   * `TRANSACTION_TIMEOUT` when polling ran out of time.
   */
  code: ErrorCode | string;
  /** Human-readable failure message. */
  message: string;
  /** Transaction hash, or `null` before one is known. */
  hash: StellarTxHash | null;
  /** Ledger sequence in which the transaction failed, if reported. */
  ledger: number | null;
  /** Base64 XDR of the transaction result, if reported. */
  resultXdr: string | null;
  /** Original error, when the failure came from a thrown exception. */
  cause?: unknown;
}

export interface UseWaitForTransactionOptions {
  /** Which RPC layer to poll. `"soroban"` uses Soroban RPC; `"classic"` uses Horizon. Default: `"soroban"`. */
  mode?: "soroban" | "classic";
  /** Polling interval in milliseconds. Default: `2000`. */
  pollIntervalMs?: number;
  /** Stop waiting and return a timeout failure after this many seconds. Default: `60`. */
  timeoutSeconds?: number;
  /** Disable polling when `false` (e.g. before the hash is known). Default: `true`. */
  enabled?: boolean;
  /** Called once when the transaction is confirmed. */
  onSuccess?: (result: WaitForTransactionResult) => void;
  /** Called once when the transaction fails on-chain or the wait times out. */
  onFailure?: (failure: TransactionFailure) => void;
}

export interface UseWaitForTransactionReturn {
  /** `"idle"` before polling, `"pending"` while waiting, then `"success"` or `"failed"`. */
  status: WaitForTransactionStatus;
  /** Confirmed result, or `null`. */
  data: WaitForTransactionResult | null;
  /** Typed failure for an on-chain failure or timeout, or `null`. */
  failure: TransactionFailure | null;
  /** Most recent polling error (network/RPC), or `null`. Polling continues after these. */
  error: Error | null;
  /** `true` while a poll request is in flight. */
  isLoading: boolean;
  /** `true` while the transaction is submitted but not yet final. */
  isPending: boolean;
  /** `true` once the transaction is confirmed. */
  isSuccess: boolean;
  /** `true` once the transaction failed on-chain or the wait timed out. */
  isError: boolean;
  /** The transaction hash being watched, or `null`. */
  hash: StellarTxHash | null;
  /** Trigger an immediate poll and restart the timeout window. */
  refetch: () => Promise<void>;
  /** Reset the hook back to its idle state. */
  reset: () => void;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Wait for a submitted transaction to reach a final status.
 *
 * This is the read-side companion to `useTransaction` / `useSorobanContract`:
 * pass the hash returned at submission time and the hook polls until the
 * network confirms or rejects it. On-chain failures and timeouts are returned
 * as a typed {@link TransactionFailure} instead of throwing, so a UI can render
 * the outcome without a `try`/`catch`.
 *
 * @example
 * ```tsx
 * const { status, data, failure } = useWaitForTransaction(hash, {
 *   mode: "soroban",
 *   timeoutSeconds: 90,
 * });
 *
 * if (status === "success") return <p>Confirmed in ledger {data?.ledger}</p>;
 * if (status === "failed") return <p>{failure?.message}</p>;
 * return <p>Waiting for confirmation…</p>;
 * ```
 */
export function useWaitForTransaction(
  hash: string | StellarTxHash | null | undefined,
  options: UseWaitForTransactionOptions = {},
): UseWaitForTransactionReturn {
  const {
    mode = "soroban",
    pollIntervalMs = 2000,
    timeoutSeconds = 60,
    enabled = true,
    onSuccess,
    onFailure,
  } = options;

  const [timedOut, setTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const isCompleteRef = useRef(false);
  const notifiedRef = useRef<"success" | "failed" | null>(null);

  const statusHook = useTransactionStatus(hash ?? null, {
    mode,
    refetchInterval: pollIntervalMs,
    timeoutSeconds,
    enabled: enabled && !timedOut,
  });

  useEffect(() => {
    isCompleteRef.current = statusHook.isComplete;
  }, [statusHook.isComplete]);

  useEffect(() => {
    setTimedOut(false);
    notifiedRef.current = null;
  }, [hash, timeoutSeconds, attempt]);

  useEffect(() => {
    if (!enabled || !hash || timeoutSeconds <= 0 || timedOut) return;

    const timer = setTimeout(() => {
      if (!isCompleteRef.current) setTimedOut(true);
    }, timeoutSeconds * 1000);

    return () => clearTimeout(timer);
  }, [enabled, hash, timeoutSeconds, attempt, timedOut]);

  const brandedHash = useMemo<StellarTxHash | null>(() => {
    if (!hash) return null;
    return typeof hash === "string" ? asTxHash(hash) : hash;
  }, [hash]);

  const data = useMemo<WaitForTransactionResult | null>(() => {
    if (statusHook.status !== "success" || !brandedHash) return null;
    return {
      hash: brandedHash,
      ledger: statusHook.ledger,
      resultXdr: statusHook.resultXdr,
    };
  }, [statusHook.status, statusHook.ledger, statusHook.resultXdr, brandedHash]);

  const failure = useMemo<TransactionFailure | null>(() => {
    if (statusHook.status === "failed") {
      return {
        code: ErrorCode.TRANSACTION_FAILED,
        message: `Transaction ${brandedHash ?? ""} failed on-chain.`,
        hash: brandedHash,
        ledger: statusHook.ledger,
        resultXdr: statusHook.resultXdr,
      };
    }
    if (timedOut) {
      return {
        code: ErrorCode.TRANSACTION_TIMEOUT,
        message: `Transaction ${brandedHash ?? ""} did not reach a final status within ${timeoutSeconds}s.`,
        hash: brandedHash,
        ledger: statusHook.ledger,
        resultXdr: statusHook.resultXdr,
      };
    }
    return null;
  }, [
    timedOut,
    timeoutSeconds,
    brandedHash,
    statusHook.status,
    statusHook.ledger,
    statusHook.resultXdr,
  ]);

  const status: WaitForTransactionStatus = useMemo(() => {
    if (statusHook.status === "success") return "success";
    if (failure) return "failed";
    if (statusHook.status === "idle") return "idle";
    return "pending";
  }, [statusHook.status, failure]);

  useEffect(() => {
    if (status === "success" && data && notifiedRef.current !== "success") {
      notifiedRef.current = "success";
      onSuccess?.(data);
    } else if (status === "failed" && failure && notifiedRef.current !== "failed") {
      notifiedRef.current = "failed";
      onFailure?.(failure);
    }
  }, [status, data, failure, onSuccess, onFailure]);

  const refetch = useCallback(async () => {
    setTimedOut(false);
    notifiedRef.current = null;
    setAttempt((value) => value + 1);
    await statusHook.refetch();
  }, [statusHook.refetch]);

  const reset = useCallback(() => {
    setTimedOut(false);
    notifiedRef.current = null;
    setAttempt((value) => value + 1);
    statusHook.reset();
  }, [statusHook.reset]);

  return {
    status,
    data,
    failure,
    error: statusHook.error,
    isLoading: statusHook.isLoading,
    isPending: status === "pending",
    isSuccess: status === "success",
    isError: status === "failed",
    hash: statusHook.hash,
    refetch,
    reset,
  };
}
