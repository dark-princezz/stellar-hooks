/**
 * @file useRegulatedAssetApproval.ts
 * @description Hook for SEP-8 regulated asset transaction approval flows.
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0008.md
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useState } from "react";

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * SEP-8 approval response statuses.
 *
 * - `"approved"` — the approval server approved the transaction and returned a
 *   modified (or the same) XDR envelope ready to be signed and submitted.
 * - `"rejected"` — the approval server rejected the transaction.
 * - `"action_required"` — the user must take additional steps (e.g. visit a
 *   URL or submit additional fields) before the transaction can be approved.
 * - `"revised"` — the server revised the transaction; the caller should re-sign.
 */
export type Sep8ApprovalStatus = "approved" | "rejected" | "action_required" | "revised";

/** Approved SEP-8 response — includes the final XDR envelope. */
export interface Sep8ApprovedResult {
  status: "approved";
  /** Base64-encoded XDR transaction envelope, ready to sign and submit. */
  tx: string;
  /** Optional human-readable message from the approval server. */
  message?: string | undefined;
}

/** Rejected SEP-8 response — includes a rejection reason. */
export interface Sep8RejectedResult {
  status: "rejected";
  /** Human-readable rejection reason. */
  error: string;
}

/** Action-required SEP-8 response — the user must complete an action first. */
export interface Sep8ActionRequiredResult {
  status: "action_required";
  /** URL the user must visit to complete the required action. */
  actionUrl?: string | undefined;
  /** HTTP method (`"GET"` or `"POST"`) for `actionUrl`. */
  actionMethod?: string | undefined;
  /** Fields the user must provide at the `actionUrl`. */
  actionFields?: string[] | undefined;
  /** Optional human-readable message from the approval server. */
  message?: string | undefined;
}

/** Revised SEP-8 response — the server revised the transaction envelope. */
export interface Sep8RevisedResult {
  status: "revised";
  /** Base64-encoded XDR of the revised transaction envelope. */
  tx: string;
  /** Optional human-readable message. */
  message?: string | undefined;
}

/** Discriminated union of all SEP-8 approval outcomes. */
export type Sep8ApprovalResult =
  | Sep8ApprovedResult
  | Sep8RejectedResult
  | Sep8ActionRequiredResult
  | Sep8RevisedResult;

export interface UseRegulatedAssetApprovalOptions {
  /**
   * URL of the SEP-8 approval server for the regulated asset.
   * Typically found in the asset's `stellar.toml` entry (`approval_server`).
   */
  approvalServer: string | null | undefined;
}

export interface UseRegulatedAssetApprovalReturn {
  /**
   * Submit a transaction (base64 XDR) to the approval server.
   * Resolves with a typed SEP-8 result discriminated by `status`.
   */
  submit: (xdr: string) => Promise<Sep8ApprovalResult>;
  /** Result of the last `submit` call, or `null`. */
  result: Sep8ApprovalResult | null;
  /** True while the approval request is in flight. */
  isLoading: boolean;
  /** Alias for `isLoading`. */
  isPending: boolean;
  /** Set when a network/HTTP error occurred (not for SEP-8 `rejected` responses). */
  error: Error | null;
  /** Clear `result` and `error`. */
  reset: () => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Parse a raw approval server response body into a typed `Sep8ApprovalResult`. */
export function parseSep8Response(body: Record<string, unknown>): Sep8ApprovalResult {
  const status = body.status as string | undefined;

  switch (status) {
    case "approved":
      if (typeof body.tx !== "string") {
        throw new Error("SEP-8 approved response is missing the `tx` field");
      }
      return {
        status: "approved",
        tx: body.tx,
        message: typeof body.message === "string" ? body.message : undefined,
      };

    case "rejected":
      return {
        status: "rejected",
        error:
          typeof body.error === "string"
            ? body.error
            : "Transaction was rejected by the approval server",
      };

    case "action_required":
      return {
        status: "action_required",
        actionUrl: typeof body.action_url === "string" ? body.action_url : undefined,
        actionMethod: typeof body.action_method === "string" ? body.action_method : undefined,
        actionFields: Array.isArray(body.action_fields)
          ? (body.action_fields as string[])
          : undefined,
        message: typeof body.message === "string" ? body.message : undefined,
      };

    case "revised":
      if (typeof body.tx !== "string") {
        throw new Error("SEP-8 revised response is missing the `tx` field");
      }
      return {
        status: "revised",
        tx: body.tx,
        message: typeof body.message === "string" ? body.message : undefined,
      };

    default:
      throw new Error(
        `SEP-8 approval server returned an unrecognised status: "${String(status)}"`
      );
  }
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Submits a transaction XDR to a SEP-8 regulated asset approval server and
 * surfaces the typed approval result.
 *
 * ```
 * approved       → result.tx is the approved envelope, ready to sign/submit
 * rejected       → result.error explains why
 * action_required → result.actionUrl / result.message describe the next step
 * revised        → result.tx is a revised envelope, re-sign before submitting
 * ```
 *
 * Network and HTTP errors (not SEP-8 `rejected` responses) are exposed through
 * `error`.
 *
 * @example
 * ```tsx
 * const { submit, result, isLoading, error } = useRegulatedAssetApproval({
 *   approvalServer: "https://approval.example.com/tx-approve",
 * });
 *
 * const approval = await submit(unsignedXdr);
 * if (approval.status === "approved") {
 *   const signed = await signTransaction(approval.tx);
 *   await submitToHorizon(signed);
 * }
 * ```
 */
export function useRegulatedAssetApproval({
  approvalServer,
}: UseRegulatedAssetApprovalOptions): UseRegulatedAssetApprovalReturn {
  const [result, setResult] = useState<Sep8ApprovalResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const submit = useCallback(
    async (xdr: string): Promise<Sep8ApprovalResult> => {
      setIsLoading(true);
      setError(null);

      try {
        if (!approvalServer) throw new Error("approvalServer is required");
        if (!xdr || typeof xdr !== "string") throw new Error("xdr is required");

        let res: Response;
        try {
          res = await fetch(approvalServer, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tx: xdr }),
          });
        } catch (networkErr) {
          throw new Error(
            networkErr instanceof Error
              ? networkErr.message
              : "Network request to approval server failed"
          );
        }

        const text = await res.text();
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(text) as Record<string, unknown>;
        } catch {
          body = {};
        }

        if (!res.ok) {
          // A `rejected` response with a 400 status is a valid SEP-8 outcome —
          // try to parse it before treating it as an HTTP error.
          if (body.status === "rejected") {
            const parsed = parseSep8Response(body);
            setResult(parsed);
            return parsed;
          }
          const message =
            typeof body.error === "string"
              ? body.error
              : typeof body.message === "string"
                ? body.message
                : `Approval server responded with ${res.status}: ${res.statusText}`;
          throw new Error(message);
        }

        const parsed = parseSep8Response(body);
        setResult(parsed);
        return parsed;
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        setError(e);
        throw e;
      } finally {
        setIsLoading(false);
      }
    },
    [approvalServer]
  );

  const reset = useCallback(() => {
    setResult(null);
    setError(null);
  }, []);

  return { submit, result, isLoading, isPending: isLoading, error, reset };
}
