/**
 * @file useAnchorProgrammaticDeposit.ts
 * @description Hook for SEP-6 non-interactive (programmatic) deposits.
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0006.md
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useState } from "react";

// ─── Types ───────────────────────────────────────────────────────────────────

/** SEP-6 `GET /deposit` query parameters (camelCase). */
export interface AnchorProgrammaticDepositParams {
  /** Asset code, e.g. `"USDC"`. */
  assetCode: string;
  /** Stellar account that should receive the deposit. */
  account: string;
  /** Asset issuer (when the anchor supports multiple assets with the same code). */
  assetIssuer?: string;
  /** SEP-10 JWT or raw Bearer token value. Added as `Authorization: Bearer <token>`. */
  authToken?: string;
  /** Memo to attach to the Stellar transaction receiving the deposit. */
  memo?: string;
  /** Type of `memo`: `"text"`, `"id"`, or `"hash"`. */
  memoType?: "text" | "id" | "hash";
  /** Desired deposit amount. */
  amount?: string;
  /** Customer e-mail address for notifications. */
  emailAddress?: string;
  /** Deposit type (e.g. `"bank_account"`, `"cash"`). */
  type?: string;
  /** ISO 3166-1 alpha-3 country code. */
  countryCode?: string;
  /** SEP-38 quote ID to use for this deposit. */
  quoteId?: string;
  /** Any additional query parameters the anchor accepts. */
  extraParams?: Record<string, string>;
}

/** Structured deposit instruction detail from SEP-6. */
export interface Sep6DepositInstruction {
  /** Human-readable label for the instruction field. */
  value: string;
  /** Display description for the instruction field. */
  description?: string;
}

/** Successful SEP-6 `/deposit` response. */
export interface AnchorProgrammaticDepositResult {
  /** Deposit instructions — where and how to send the off-chain funds (e.g. bank account number). */
  how: string;
  /** Anchor-assigned transaction ID. */
  id?: string | undefined;
  /** Estimated seconds until deposit completes. */
  eta?: number | undefined;
  /** Minimum supported deposit amount. */
  minAmount?: number | undefined;
  /** Maximum supported deposit amount. */
  maxAmount?: number | undefined;
  /** Fixed fee charged by the anchor. */
  feeFixed?: number | undefined;
  /** Percentage fee charged by the anchor. */
  feePercent?: number | undefined;
  /** Additional free-form information from the anchor. */
  extraInfo?: { message?: string | undefined; [key: string]: unknown } | undefined;
  /** Structured deposit instructions keyed by field name. */
  instructions?: Record<string, Sep6DepositInstruction> | undefined;
  /** Raw response body for access to any non-standard fields. */
  raw: Record<string, unknown>;
}

/** SEP-6 error categories. */
export type Sep6ErrorKind =
  | "customer_info_required"   // SEP-12 KYC needs to be completed first
  | "non_interactive_customer_info_required"
  | "invalid_parameters"
  | "authentication_required"
  | "forbidden"
  | "not_found"
  | "server_error"
  | "network_error"
  | "unknown";

/** Typed SEP-6 error — carries both the message and a machine-readable kind. */
export class Sep6Error extends Error {
  readonly kind: Sep6ErrorKind;
  readonly statusCode?: number | undefined;
  /** Type string from the anchor response body, if present. */
  readonly anchorType?: string | undefined;
  /** Fields the anchor requires, present for `customer_info_required`. */
  readonly fields?: Record<string, unknown> | undefined;

  constructor(
    message: string,
    kind: Sep6ErrorKind,
    opts?: {
      statusCode?: number | undefined;
      anchorType?: string | undefined;
      fields?: Record<string, unknown> | undefined;
    }
  ) {
    super(message);
    this.name = "Sep6Error";
    this.kind = kind;
    this.statusCode = opts?.statusCode;
    this.anchorType = opts?.anchorType;
    this.fields = opts?.fields;
  }
}

export interface UseAnchorProgrammaticDepositOptions {
  /**
   * Anchor's SEP-6 `TRANSFER_SERVER` base URL
   * (see `useAnchorInfo(...).transferServerSep6`).
   */
  anchorUrl: string | null | undefined;
}

export interface UseAnchorProgrammaticDepositReturn {
  /** Trigger a SEP-6 deposit request. Resolves with deposit instructions on success. */
  deposit: (
    params: AnchorProgrammaticDepositParams
  ) => Promise<AnchorProgrammaticDepositResult>;
  /** Deposit instructions from the last successful request, or `null`. */
  data: AnchorProgrammaticDepositResult | null;
  /** True while the request is in flight. */
  isLoading: boolean;
  /** Alias for `isLoading` (matches React Query / TanStack Query naming). */
  isPending: boolean;
  /** Last error, if any. `Sep6Error` for anchor-level errors, plain `Error` otherwise. */
  error: Sep6Error | Error | null;
  /** Clear `data` and `error`. */
  reset: () => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Build the SEP-6 `/deposit` URL from an anchor base URL and deposit params,
 * converting camelCase fields to the SEP-6 snake_case query parameters.
 */
export function buildSep6DepositUrl(
  anchorUrl: string,
  params: AnchorProgrammaticDepositParams
): string {
  const base = anchorUrl.replace(/\/+$/, "");
  const url = new URL(`${base}/deposit`);

  url.searchParams.set("asset_code", params.assetCode);
  url.searchParams.set("account", params.account);
  if (params.assetIssuer) url.searchParams.set("asset_issuer", params.assetIssuer);
  if (params.memo) url.searchParams.set("memo", params.memo);
  if (params.memoType) url.searchParams.set("memo_type", params.memoType);
  if (params.amount) url.searchParams.set("amount", params.amount);
  if (params.emailAddress) url.searchParams.set("email_address", params.emailAddress);
  if (params.type) url.searchParams.set("type", params.type);
  if (params.countryCode) url.searchParams.set("country_code", params.countryCode);
  if (params.quoteId) url.searchParams.set("quote_id", params.quoteId);

  if (params.extraParams) {
    for (const [key, value] of Object.entries(params.extraParams)) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

/**
 * Map an HTTP status code and optional anchor type to a `Sep6ErrorKind`.
 * @internal
 */
function classifyError(
  status: number,
  anchorType?: string
): Sep6ErrorKind {
  if (
    anchorType === "customer_info_required" ||
    anchorType === "non_interactive_customer_info_needed"
  ) {
    return "customer_info_required";
  }
  if (anchorType === "non_interactive_customer_info_required") {
    return "non_interactive_customer_info_required";
  }
  switch (status) {
    case 400: return "invalid_parameters";
    case 401: return "authentication_required";
    case 403: return "forbidden";
    case 404: return "not_found";
  }
  if (status >= 500) return "server_error";
  return "unknown";
}

/**
 * Parse a raw SEP-6 success body into a typed result.
 * @internal
 */
function parseSep6DepositResponse(raw: Record<string, unknown>): AnchorProgrammaticDepositResult {
  if (typeof raw.how !== "string" || !raw.how) {
    throw new Sep6Error(
      "Anchor returned a SEP-6 deposit response without a `how` field",
      "unknown"
    );
  }

  return {
    how: raw.how,
    id: typeof raw.id === "string" ? raw.id : undefined,
    eta: typeof raw.eta === "number" ? raw.eta : undefined,
    minAmount: typeof raw.min_amount === "number" ? raw.min_amount : undefined,
    maxAmount: typeof raw.max_amount === "number" ? raw.max_amount : undefined,
    feeFixed: typeof raw.fee_fixed === "number" ? raw.fee_fixed : undefined,
    feePercent: typeof raw.fee_percent === "number" ? raw.fee_percent : undefined,
    extraInfo: raw.extra_info != null ? (raw.extra_info as { message?: string }) : undefined,
    instructions:
      raw.instructions != null
        ? (raw.instructions as Record<string, Sep6DepositInstruction>)
        : undefined,
    raw,
  };
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Requests deposit instructions from an anchor's SEP-6 `GET /deposit` endpoint
 * without launching an interactive window.  Useful for programmatic (back-end
 * or mobile) deposit flows.
 *
 * @example
 * ```tsx
 * const { transferServerSep6 } = useAnchorInfo({ domain: "testanchor.stellar.org" });
 * const { deposit, data, isLoading, error } = useAnchorProgrammaticDeposit({
 *   anchorUrl: transferServerSep6,
 * });
 *
 * const result = await deposit({
 *   assetCode: "USDC",
 *   account: publicKey,
 *   authToken: jwt,
 *   amount: "100",
 * });
 * // result.how — where to send the off-chain funds
 * ```
 */
export function useAnchorProgrammaticDeposit({
  anchorUrl,
}: UseAnchorProgrammaticDepositOptions): UseAnchorProgrammaticDepositReturn {
  const [data, setData] = useState<AnchorProgrammaticDepositResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Sep6Error | Error | null>(null);

  const deposit = useCallback(
    async (
      params: AnchorProgrammaticDepositParams
    ): Promise<AnchorProgrammaticDepositResult> => {
      setIsLoading(true);
      setError(null);

      try {
        if (!anchorUrl) throw new Error("anchorUrl is required");

        const url = buildSep6DepositUrl(anchorUrl, params);
        const headers: Record<string, string> = {};
        if (params.authToken) {
          headers["Authorization"] = `Bearer ${params.authToken}`;
        }

        let res: Response;
        try {
          res = await fetch(url, { headers });
        } catch (networkErr) {
          const e = new Sep6Error(
            networkErr instanceof Error ? networkErr.message : "Network request failed",
            "network_error"
          );
          setError(e);
          throw e;
        }

        const text = await res.text();
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(text) as Record<string, unknown>;
        } catch {
          body = {};
        }

        if (!res.ok) {
          const anchorType =
            typeof body.type === "string" ? body.type : undefined;
          const message =
            typeof body.error === "string"
              ? body.error
              : typeof body.message === "string"
                ? body.message
                : `SEP-6 request failed (${res.status}): ${res.statusText}`;
          const kind = classifyError(res.status, anchorType);
          const e = new Sep6Error(message, kind, {
            statusCode: res.status,
            anchorType,
            fields:
              body.fields != null
                ? (body.fields as Record<string, unknown>)
                : undefined,
          });
          setError(e);
          throw e;
        }

        const result = parseSep6DepositResponse(body);
        setData(result);
        return result;
      } catch (err) {
        if (err instanceof Sep6Error || err instanceof Error) {
          setError(err);
          throw err;
        }
        const e = new Error(String(err));
        setError(e);
        throw e;
      } finally {
        setIsLoading(false);
      }
    },
    [anchorUrl]
  );

  const reset = useCallback(() => {
    setData(null);
    setError(null);
  }, []);

  return { deposit, data, isLoading, isPending: isLoading, error, reset };
}
