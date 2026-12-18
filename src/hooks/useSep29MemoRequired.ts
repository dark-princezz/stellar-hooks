/**
 * @file useSep29MemoRequired.ts
 * @description Hook for SEP-29 memo-required destination checks before building payments.
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useState } from "react";
import { checkDataEntriesForMemoRequired, validateMemoForDestination } from "../utils/sep29";
import type { MemoRequiredCheckResult, MemoRequiredStatus } from "../utils/sep29";

// ─── Types ───────────────────────────────────────────────────────────────────

export type { MemoRequiredCheckResult, MemoRequiredStatus };

/** How the hook should behave when a memo is required but absent. */
export type Sep29EnforcementMode =
  /** Block payment construction and throw an error. */
  | "blocking"
  /** Expose a warning/flag but allow construction to proceed. */
  | "warning";

export interface UseSep29MemoRequiredOptions {
  /** Horizon base URL used to look up account data. */
  horizonUrl: string | null | undefined;
  /**
   * What to do when `memoRequired` is `true` and no memo is provided on
   * `checkAndValidate`. Defaults to `"warning"`.
   */
  enforcementMode?: Sep29EnforcementMode;
}

/** Outcome of `checkAndValidate` — combines the SEP-29 check with memo validation. */
export interface Sep29ValidationResult extends MemoRequiredCheckResult {
  /**
   * True when the destination requires a memo AND the caller did not supply
   * one.  Always `false` in `"warning"` mode (the check surfaces the flag but
   * does not throw).  In `"blocking"` mode, `checkAndValidate` throws before
   * this value is ever returned as `true`.
   */
  memoMissing: boolean;
  /** Human-readable warning message, or `null` when no issue was detected. */
  warning: string | null;
}

export interface UseSep29MemoRequiredReturn {
  /**
   * Query the destination account's data entries to determine whether a memo
   * is required, then validate the supplied `memo` against the SEP-29 policy.
   *
   * In `"blocking"` mode: throws a `Sep29MemoRequiredError` when the
   * destination requires a memo and none was provided.
   *
   * In `"warning"` mode: resolves with `memoMissing: true` and a `warning`
   * string instead of throwing.
   */
  checkAndValidate: (
    destination: string,
    memo: string | undefined | null
  ) => Promise<Sep29ValidationResult>;
  /**
   * Query whether a destination requires a memo without validating a specific
   * memo value.  Useful when building the payment form before the user has
   * finished typing.
   */
  check: (destination: string) => Promise<MemoRequiredCheckResult>;
  /** Result of the last `checkAndValidate` or `check` call, or `null`. */
  lastResult: Sep29ValidationResult | null;
  /** True while a Horizon request is in flight. */
  isLoading: boolean;
  /** Last error, if any (network/HTTP errors, not validation failures). */
  error: Error | null;
  /** Clear `lastResult` and `error`. */
  reset: () => void;
}

/** Thrown by `checkAndValidate` in `"blocking"` mode when a memo is required but missing. */
export class Sep29MemoRequiredError extends Error {
  readonly destination: string;
  constructor(destination: string) {
    super(
      `Destination ${destination} requires a memo (SEP-29). ` +
        "Provide a memo before building this payment."
    );
    this.name = "Sep29MemoRequiredError";
    this.destination = destination;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Minimal Horizon account shape we need. */
interface HorizonAccountRecord {
  data_attr?: Record<string, string>;
  data?: Record<string, string>;
}

async function fetchAccountData(
  horizonUrl: string,
  destination: string,
  signal?: AbortSignal
): Promise<{ status: MemoRequiredStatus; memoRequired: boolean }> {
  const url = `${horizonUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(destination)}`;
  let res: Response;
  try {
    res = await fetch(url, signal ? { signal } : undefined);
  } catch (err) {
    throw new Error(
      err instanceof Error ? err.message : "Network request failed while checking SEP-29 memo requirement"
    );
  }

  if (res.status === 404) {
    return { status: "not_found", memoRequired: false };
  }
  if (!res.ok) {
    throw new Error(
      `Horizon responded with ${res.status} when checking memo requirement for ${destination}`
    );
  }

  const account = (await res.json()) as HorizonAccountRecord;
  const dataEntries = account.data_attr ?? account.data ?? {};
  const memoRequired = checkDataEntriesForMemoRequired(dataEntries);
  return { status: memoRequired ? "required" : "not_required", memoRequired };
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Checks whether a Stellar destination account requires a memo (SEP-29)
 * before a payment is built. Can operate in `"blocking"` mode (throws when
 * memo is required but absent) or `"warning"` mode (surfaces a flag/message
 * without throwing).
 *
 * @example
 * ```tsx
 * const { checkAndValidate, lastResult, isLoading } = useSep29MemoRequired({
 *   horizonUrl: "https://horizon-testnet.stellar.org",
 *   enforcementMode: "blocking",
 * });
 *
 * // Before building the payment:
 * const result = await checkAndValidate(destination, memo);
 * // In "warning" mode result.memoMissing is true when memo is absent; in
 * // "blocking" mode this line throws instead.
 * ```
 */
export function useSep29MemoRequired({
  horizonUrl,
  enforcementMode = "warning",
}: UseSep29MemoRequiredOptions): UseSep29MemoRequiredReturn {
  const [lastResult, setLastResult] = useState<Sep29ValidationResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const check = useCallback(
    async (destination: string): Promise<MemoRequiredCheckResult> => {
      if (!horizonUrl) throw new Error("horizonUrl is required for SEP-29 memo checks");

      setIsLoading(true);
      setError(null);
      try {
        const result = await fetchAccountData(horizonUrl, destination);
        return result;
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        setError(e);
        throw e;
      } finally {
        setIsLoading(false);
      }
    },
    [horizonUrl]
  );

  const checkAndValidate = useCallback(
    async (
      destination: string,
      memo: string | undefined | null
    ): Promise<Sep29ValidationResult> => {
      if (!horizonUrl) throw new Error("horizonUrl is required for SEP-29 memo checks");

      setIsLoading(true);
      setError(null);
      try {
        const { status, memoRequired } = await fetchAccountData(horizonUrl, destination);

        const { valid: memoValid, message } = validateMemoForDestination(memoRequired, memo);
        const memoMissing = !memoValid;

        if (memoMissing && enforcementMode === "blocking") {
          throw new Sep29MemoRequiredError(destination);
        }

        const validation: Sep29ValidationResult = {
          status,
          memoRequired,
          memoMissing,
          warning: message,
        };
        setLastResult(validation);
        return validation;
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        setError(e);
        throw e;
      } finally {
        setIsLoading(false);
      }
    },
    [horizonUrl, enforcementMode]
  );

  const reset = useCallback(() => {
    setLastResult(null);
    setError(null);
  }, []);

  return { checkAndValidate, check, lastResult, isLoading, error, reset };
}
