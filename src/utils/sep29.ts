/**
 * @file sep29.ts
 * @description Utilities for SEP-29 memo-required destination checks.
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md
 * @package stellar-hooks
 * @license MIT
 */

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * A Stellar account data-entry key used by SEP-29 to signal that all payments
 * to this account must carry a memo.
 */
export const SEP29_MEMO_REQUIRED_KEY = "config.memo_required" as const;

/**
 * Outcome of a SEP-29 memo-required check.
 *
 * - `"required"` — the destination account has set `config.memo_required` = `"1"`.
 * - `"not_required"` — the account exists and has not set the flag.
 * - `"not_found"` — the account does not exist on the network yet.
 * - `"unknown"` — the check could not be completed (network error, etc.).
 */
export type MemoRequiredStatus = "required" | "not_required" | "not_found" | "unknown";

/**
 * Result of `checkMemoRequired`.
 */
export interface MemoRequiredCheckResult {
  /** Machine-readable status. */
  status: MemoRequiredStatus;
  /** True when `status === "required"`. */
  memoRequired: boolean;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Check whether a destination account requires a memo on incoming payments
 * by inspecting its Stellar account data entries (as returned by Horizon's
 * `/accounts/{account_id}` response).
 *
 * @param dataEntries  The `data_attr` / `data` record from a Horizon account
 *                     response — values are base64-encoded strings.
 */
export function checkDataEntriesForMemoRequired(
  dataEntries: Record<string, string>
): boolean {
  const raw = dataEntries[SEP29_MEMO_REQUIRED_KEY];
  if (raw === undefined) return false;
  // The value is base64-encoded; "1" base64-encodes to "MQ=="
  try {
    const decoded = typeof atob === "function"
      ? atob(raw)
      : Buffer.from(raw, "base64").toString("utf8");
    return decoded.trim() === "1";
  } catch {
    return false;
  }
}

/** Validate that `memo` is non-empty when `memoRequired` is true. */
export function validateMemoForDestination(
  memoRequired: boolean,
  memo: string | undefined | null
): { valid: boolean; message: string | null } {
  if (!memoRequired) return { valid: true, message: null };
  const hasValue = typeof memo === "string" && memo.trim().length > 0;
  return {
    valid: hasValue,
    message: hasValue ? null : "This destination requires a memo",
  };
}
