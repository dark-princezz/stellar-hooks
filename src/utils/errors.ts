/**
 * @file errors.ts
 * @description Standardized error structures for all stellar-hooks.
 * @package stellar-hooks
 * @license MIT
 */

import { getErrorString } from "./errorStrings";

/**
 * Standardized error code enum so consumers can reliably branch on error types.
 */
export enum ErrorCode {
  // Wallet errors
  WALLET_NOT_CONNECTED = "WALLET_NOT_CONNECTED",
  WALLET_NOT_INSTALLED = "WALLET_NOT_INSTALLED",
  FREIGHTER_NOT_INSTALLED = "FREIGHTER_NOT_INSTALLED",
  USER_REJECTED = "USER_REJECTED",
  WALLET_CONNECTION_FAILED = "WALLET_CONNECTION_FAILED",
  WALLET_SIGN_FAILED = "WALLET_SIGN_FAILED",

  // Transaction / Execution errors
  TRANSACTION_FAILED = "TRANSACTION_FAILED",
  TRANSACTION_TIMEOUT = "TRANSACTION_TIMEOUT",
  SIMULATION_ERROR = "SIMULATION_ERROR",
  SIMULATION_FAILED = "SIMULATION_FAILED",
  TX_SUBMIT_FAILED = "TX_SUBMIT_FAILED",
  SEQUENCE_MISMATCH = "SEQUENCE_MISMATCH",
  INSUFFICIENT_BALANCE = "INSUFFICIENT_BALANCE",
  FEE_TOO_LOW = "FEE_TOO_LOW",

  // Network / RPC errors
  RATE_LIMITED = "RATE_LIMITED",
  NETWORK_ERROR = "NETWORK_ERROR",
  RPC_ERROR = "RPC_ERROR",
  ACCOUNT_NOT_FOUND = "ACCOUNT_NOT_FOUND",
  CONTRACT_NOT_FOUND = "CONTRACT_NOT_FOUND",
  ENTRY_NOT_FOUND = "ENTRY_NOT_FOUND",
  RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND",

  // Validation / Configuration errors
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_PUBLIC_KEY = "INVALID_PUBLIC_KEY",
  INVALID_CONTRACT_ID = "INVALID_CONTRACT_ID",
  INVALID_PARAMETERS = "INVALID_PARAMETERS",
  INVALID_NETWORK = "INVALID_NETWORK",
  UNSUPPORTED_OPERATION = "UNSUPPORTED_OPERATION",

  // General / Fallback
  UNKNOWN_ERROR = "UNKNOWN_ERROR",
}

export type ErrorCodeType = `${ErrorCode}` | ErrorCode;

/**
 * Typed enum for common Horizon transaction result codes (#1377).
 */
export enum TransactionResultCode {
  TX_SUCCESS = "tx_success",
  TX_FAILED = "tx_failed",
  TX_TOO_EARLY = "tx_too_early",
  TX_TOO_LATE = "tx_too_late",
  TX_MISSING_OPERATION = "tx_missing_operation",
  TX_BAD_SEQ = "tx_bad_seq",
  TX_BAD_AUTH = "tx_bad_auth",
  TX_INSUFFICIENT_BALANCE = "tx_insufficient_balance",
  TX_NO_SOURCE_ACCOUNT = "tx_no_source_account",
  TX_INSUFFICIENT_FEE = "tx_insufficient_fee",
  TX_BAD_AUTH_EXTRA = "tx_bad_auth_extra",
  TX_INTERNAL_ERROR = "tx_internal_error",
  TX_NOT_SUPPORTED = "tx_not_supported",
  TX_FEE_BUMP_INNER_FAILED = "tx_fee_bump_inner_failed",
}

/**
 * Typed enum for common Horizon operation result codes (#1377).
 */
export enum OperationResultCode {
  OP_SUCCESS = "op_success",
  OP_BAD_AUTH = "op_bad_auth",
  OP_NO_ACCOUNT = "op_no_account",
  OP_NOT_SUPPORTED = "op_not_supported",
  OP_TOO_MANY_SUBENTRIES = "op_too_many_subentries",
  OP_EXCEEDED_WORK_LIMIT = "op_exceeded_work_limit",
  OP_UNDERFUNDED = "op_underfunded",
  OP_LOW_RESERVE = "op_low_reserve",
  OP_SRC_NO_TRUST = "op_src_no_trust",
  OP_SRC_NOT_AUTHORIZED = "op_src_not_authorized",
  OP_NO_DESTINATION = "op_no_destination",
  OP_NO_TRUST = "op_no_trust",
  OP_NOT_AUTHORIZED = "op_not_authorized",
  OP_LINE_FULL = "op_line_full",
  OP_NO_ISSUER = "op_no_issuer",
  OP_OVER_SOURCE_MAX = "op_over_source_max",
  OP_UNDER_DEST_MIN = "op_under_dest_min",
  OP_CROSS_SELF = "op_cross_self",
  OP_BUY_NO_TRUST = "op_buy_no_trust",
  OP_SELL_NO_TRUST = "op_sell_no_trust",
  OP_OFFER_NOT_FOUND = "op_offer_not_found",
  OP_MALFORMED = "op_malformed",
  OP_ALREADY_EXISTS = "op_already_exists",
}

/**
 * Plain-language messages for Horizon transaction and operation result codes (#1375).
 */
export const RESULT_CODE_MESSAGES: Record<string, string> = {
  [TransactionResultCode.TX_SUCCESS]: "The transaction succeeded.",
  [TransactionResultCode.TX_FAILED]: "One or more operations in the transaction failed.",
  [TransactionResultCode.TX_TOO_EARLY]: "The transaction time bounds are in the future.",
  [TransactionResultCode.TX_TOO_LATE]: "The transaction time bounds have expired.",
  [TransactionResultCode.TX_MISSING_OPERATION]: "The transaction contains no operations.",
  [TransactionResultCode.TX_BAD_SEQ]: "The sequence number does not match the source account's current sequence number.",
  [TransactionResultCode.TX_BAD_AUTH]: "Too few valid signatures were provided for this transaction.",
  [TransactionResultCode.TX_INSUFFICIENT_BALANCE]: "The source account does not have enough balance to pay the transaction fee.",
  [TransactionResultCode.TX_NO_SOURCE_ACCOUNT]: "The source account does not exist on the network.",
  [TransactionResultCode.TX_INSUFFICIENT_FEE]: "The transaction fee is lower than the current network minimum.",
  [TransactionResultCode.TX_BAD_AUTH_EXTRA]: "Unused signatures were attached to the transaction.",
  [TransactionResultCode.TX_INTERNAL_ERROR]: "An unknown internal error occurred on the network.",
  [TransactionResultCode.TX_NOT_SUPPORTED]: "This transaction type is not supported by the current protocol version.",
  [TransactionResultCode.TX_FEE_BUMP_INNER_FAILED]: "The inner transaction wrapped by the fee bump failed.",
  [OperationResultCode.OP_SUCCESS]: "The operation succeeded.",
  [OperationResultCode.OP_BAD_AUTH]: "The operation is missing required signatures.",
  [OperationResultCode.OP_NO_ACCOUNT]: "The source account for this operation does not exist.",
  [OperationResultCode.OP_NOT_SUPPORTED]: "This operation is not supported.",
  [OperationResultCode.OP_TOO_MANY_SUBENTRIES]: "The account has reached its maximum number of subentries.",
  [OperationResultCode.OP_EXCEEDED_WORK_LIMIT]: "The operation exceeded the network work limit.",
  [OperationResultCode.OP_UNDERFUNDED]: "The source account does not have enough funds for this operation.",
  [OperationResultCode.OP_LOW_RESERVE]: "This operation would drop the account below the required minimum reserve.",
  [OperationResultCode.OP_SRC_NO_TRUST]: "The source account does not have a trustline for this asset.",
  [OperationResultCode.OP_SRC_NOT_AUTHORIZED]: "The source account is not authorized to send this asset.",
  [OperationResultCode.OP_NO_DESTINATION]: "The destination account does not exist.",
  [OperationResultCode.OP_NO_TRUST]: "The destination account does not have a trustline for this asset.",
  [OperationResultCode.OP_NOT_AUTHORIZED]: "The destination account is not authorized to hold this asset.",
  [OperationResultCode.OP_LINE_FULL]: "The destination trustline limit would be exceeded.",
  [OperationResultCode.OP_NO_ISSUER]: "The asset issuer account does not exist.",
  [OperationResultCode.OP_OVER_SOURCE_MAX]: "The required source amount exceeded your maximum.",
  [OperationResultCode.OP_UNDER_DEST_MIN]: "The received destination amount fell below your minimum.",
  [OperationResultCode.OP_CROSS_SELF]: "The offer would cross an existing offer from the same account.",
  [OperationResultCode.OP_BUY_NO_TRUST]: "The account lacks a trustline for the asset being bought.",
  [OperationResultCode.OP_SELL_NO_TRUST]: "The account lacks a trustline for the asset being sold.",
  [OperationResultCode.OP_OFFER_NOT_FOUND]: "The referenced offer could not be found.",
  [OperationResultCode.OP_MALFORMED]: "The operation parameters are malformed.",
  [OperationResultCode.OP_ALREADY_EXISTS]: "The resource created by this operation already exists.",
};

/**
 * Translates a Horizon transaction or operation result code into a readable message (#1375).
 */
export function getResultCodeMessage(resultCode: string): string {
  return RESULT_CODE_MESSAGES[resultCode] ?? `Unknown Stellar result code: ${resultCode}`;
}

/**
 * Standardized error class thrown or returned by all hooks in the library.
 * Replaces raw generic Error objects to provide predictable shape: { message, code, cause, context, txHash, resultXdr }
 */
export class StellarHookError extends Error {
  public code: ErrorCode | string | undefined;
  public context: Record<string, unknown> | undefined;
  /** Optional transaction hash for support and debugging (#1379). */
  public txHash: string | undefined;
  /** Optional base64-encoded result XDR for support and debugging (#1379). */
  public resultXdr: string | undefined;

  constructor(
    message: string,
    options?: {
      code?: ErrorCode | string;
      cause?: unknown;
      context?: Record<string, unknown>;
      txHash?: string;
      resultXdr?: string;
    }
  ) {
    super(message);
    
    this.name = 'StellarHookError';
    this.code = options?.code;
    this.context = options?.context;
    this.txHash = options?.txHash ?? (typeof options?.context?.txHash === "string" ? options.context.txHash : undefined);
    this.resultXdr = options?.resultXdr ?? (typeof options?.context?.resultXdr === "string" ? options.context.resultXdr : undefined);

    if (options?.cause !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this as any).cause = options.cause;
    }

    // Maintains proper stack trace for where our error was thrown (only available on V8)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, StellarHookError);
    }
  }

  /**
   * Helper to wrap unknown caught errors into a StellarHookError with a structured error code.
   */
  static from(
    err: unknown,
    fallbackMessage = getErrorString("unknownError"),
    additionalContext?: Record<string, unknown>,
    fallbackCode?: ErrorCode | string
  ): StellarHookError {
    if (err instanceof StellarHookError) {
      if (additionalContext) {
        err.context = { ...err.context, ...additionalContext };
      }
      if (fallbackCode && !err.code) {
        err.code = fallbackCode;
      }
      return err;
    }

    const message = err instanceof Error ? err.message : typeof err === 'string' ? err : fallbackMessage;
    let code: ErrorCode | string | undefined = err instanceof Error && 'code' in err ? String((err as { code?: unknown }).code) : fallbackCode;

    if (!code) {
      if (isUserRejectionMessage(message)) {
        code = ErrorCode.USER_REJECTED;
      } else if (/not installed|is not installed/i.test(message)) {
        code = ErrorCode.WALLET_NOT_INSTALLED;
      } else if (/not connected|is not connected|connect\(\) first/i.test(message)) {
        code = ErrorCode.WALLET_NOT_CONNECTED;
      } else if (/timed out|timeout/i.test(message)) {
        code = ErrorCode.TRANSACTION_TIMEOUT;
      } else if (/simulation|simulate/i.test(message)) {
        code = ErrorCode.SIMULATION_ERROR;
      } else if (/429|rate.?limit|too many requests/i.test(message)) {
        code = ErrorCode.RATE_LIMITED;
      } else if (/network|fetch|ECONNREFUSED|NetworkError/i.test(message)) {
        code = ErrorCode.NETWORK_ERROR;
      } else if (/valid.*stellar|invalid.*public key|invalid.*contract/i.test(message)) {
        code = ErrorCode.VALIDATION_ERROR;
      } else {
        code = ErrorCode.UNKNOWN_ERROR;
      }
    }

    const opts: { code?: ErrorCode | string; cause?: unknown; context?: Record<string, unknown> } = {
      code,
      cause: err,
    };
    if (additionalContext !== undefined) opts.context = additionalContext;

    // Return a typed RateLimitedError when the error is a 429
    if (code === ErrorCode.RATE_LIMITED) {
      let retryAfter: number | undefined;
      let endpoint: string | undefined;
      if (err instanceof Error) {
        // Check for retryAfter property on the original error (some SDKs expose it)
        if ("retryAfter" in err && typeof (err as { retryAfter?: unknown }).retryAfter === "number") {
          retryAfter = (err as { retryAfter: number }).retryAfter;
        }
        // Check for Retry-After header in response property
        if ("response" in err) {
          const resp = (err as { response?: { headers?: Record<string, string> | Headers; url?: string } }).response;
          if (resp?.headers) {
            const headers = resp.headers;
            const retryAfterHeader = headers instanceof Headers
              ? headers.get("retry-after")
              : (headers as Record<string, string>)["retry-after"] ?? (headers as Record<string, string>)["Retry-After"];
            if (retryAfterHeader) {
              const parsed = parseInt(retryAfterHeader, 10);
              if (!isNaN(parsed)) retryAfter = parsed;
            }
          }
          if (resp?.url) endpoint = resp.url;
        }
        // Check for status property
        if ("status" in err && (err as { status?: unknown }).status === 429) {
          // Already confirmed 429
        }
      }
      return new RateLimitedError(message, { retryAfter, endpoint, cause: err, context: additionalContext });
    }

    return new StellarHookError(message, opts);
  }
}

// ─── UserRejectedError ──────────────────────────────────────────────────────────

/**
 * Error thrown when the user explicitly rejects a wallet interaction
 * (e.g. dismissing a Freighter signature popup, denying a connection request).
 *
 * Extends {@link StellarHookError} with a fixed `code` of `ErrorCode.USER_REJECTED` so
 * consumers can reliably distinguish intentional user cancellations from
 * unexpected failures:
 *
 * @example
 * ```ts
 * try {
 *   await signTransaction(xdr);
 * } catch (err) {
 *   if (err instanceof UserRejectedError || (err instanceof StellarHookError && err.code === ErrorCode.USER_REJECTED)) {
 *     // User dismissed the popup — no error report needed
 *     return;
 *   }
 *   // Handle real errors (network, on-chain failure, etc.)
 *   console.error(err);
 * }
 * ```
 */
export class UserRejectedError extends StellarHookError {
  /** Wallet ID that triggered the rejection (e.g. `"freighter"`, `"albedo"`). */
  public readonly walletId: string | undefined;
  /** The operation the user rejected (e.g. `"signTransaction"`, `"connect"`). */
  public readonly operation: string | undefined;

  constructor(
    message: string,
    options?: {
      cause?: unknown;
      walletId?: string;
      operation?: string;
    }
  ) {
    super(message, {
      code: ErrorCode.USER_REJECTED,
      cause: options?.cause,
      context: {
        walletId: options?.walletId,
        operation: options?.operation,
      },
    });

    this.name = 'UserRejectedError';
    this.walletId = options?.walletId;
    this.operation = options?.operation;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, UserRejectedError);
    }
  }
}

// ─── FreighterNotInstalledError ───────────────────────────────────────────────

/**
 * Thrown when an operation requires the Freighter browser extension but it is
 * not installed (or not reachable) in the current environment.
 *
 * Extends {@link StellarHookError} with a fixed `code` of `"FREIGHTER_NOT_INSTALLED"`
 * so consumers can reliably detect and react to this specific failure mode,
 * e.g. by showing an "Install Freighter" prompt.
 *
 * @example
 * ```ts
 * try {
 *   await signTransaction(xdr);
 * } catch (err) {
 *   if (err instanceof FreighterNotInstalledError) {
 *     return <InstallFreighterPrompt />;
 *   }
 * }
 * ```
 */
export class FreighterNotInstalledError extends StellarHookError {
  constructor(
    message = getErrorString("freighterNotInstalled"),
    options?: { cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.FREIGHTER_NOT_INSTALLED,
      ...(options?.cause !== undefined && { cause: options.cause }),
      ...(options?.context !== undefined && { context: options.context }),
    });
    this.name = "FreighterNotInstalledError";
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, FreighterNotInstalledError);
    }
  }
}

// ─── WalletNotConnectedError ──────────────────────────────────────────────────

/**
 * Thrown when an operation requires an active wallet connection, but no wallet is connected.
 */
export class WalletNotConnectedError extends StellarHookError {
  constructor(
    message = getErrorString("walletNotConnected"),
    options?: { cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.WALLET_NOT_CONNECTED,
      cause: options?.cause,
      context: options?.context,
    });
    this.name = "WalletNotConnectedError";
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, WalletNotConnectedError);
    }
  }
}

// ─── WalletNotInstalledError ──────────────────────────────────────────────────

/**
 * Thrown when a specified wallet extension is not installed or reachable in the environment.
 */
export class WalletNotInstalledError extends StellarHookError {
  public readonly walletId: string | undefined;

  constructor(
    message = getErrorString("walletNotInstalled"),
    options?: { walletId?: string; cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.WALLET_NOT_INSTALLED,
      cause: options?.cause,
      context: { ...options?.context, walletId: options?.walletId },
    });
    this.name = "WalletNotInstalledError";
    this.walletId = options?.walletId;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, WalletNotInstalledError);
    }
  }
}

// ─── TransactionFailedError ───────────────────────────────────────────────────

/**
 * Thrown when a Stellar or Soroban transaction fails to submit or validate on-chain.
 */
export class TransactionFailedError extends StellarHookError {
  public readonly txHash: string | undefined;
  public readonly resultCode: string | undefined;

  constructor(
    message: string,
    options?: { txHash?: string; resultCode?: string; cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.TRANSACTION_FAILED,
      cause: options?.cause,
      context: { ...options?.context, txHash: options?.txHash, resultCode: options?.resultCode },
    });
    this.name = "TransactionFailedError";
    this.txHash = options?.txHash;
    this.resultCode = options?.resultCode;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, TransactionFailedError);
    }
  }
}

// ─── TransactionTimeoutError ──────────────────────────────────────────────────

/**
 * Thrown when a transaction confirmation polling loop times out.
 */
export class TransactionTimeoutError extends StellarHookError {
  public readonly txHash: string | undefined;

  constructor(
    message = getErrorString("transactionTimeout"),
    options?: { txHash?: string; cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.TRANSACTION_TIMEOUT,
      cause: options?.cause,
      context: { ...options?.context, txHash: options?.txHash },
    });
    this.name = "TransactionTimeoutError";
    this.txHash = options?.txHash;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, TransactionTimeoutError);
    }
  }
}

// ─── NetworkError ─────────────────────────────────────────────────────────────

/**
 * Thrown when a network or transport error occurs during RPC/Horizon calls.
 */
export class NetworkError extends StellarHookError {
  constructor(
    message = getErrorString("networkError"),
    options?: { cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.NETWORK_ERROR,
      cause: options?.cause,
      context: options?.context,
    });
    this.name = "NetworkError";
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, NetworkError);
    }
  }
}

// ─── RateLimitedError ─────────────────────────────────────────────────────────

/**
 * Thrown when a Horizon or Soroban RPC endpoint returns an HTTP 429 (Too Many
 * Requests) rate-limit response.
 *
 * Extends {@link StellarHookError} with a fixed `code` of `ErrorCode.RATE_LIMITED`
 * and exposes the server's `Retry-After` hint (in seconds) so consumers can
 * schedule an intelligent retry rather than guessing.
 *
 * @example
 * ```ts
 * try {
 *   const { account } = useStellarAccount(publicKey);
 * } catch (err) {
 *   if (err instanceof RateLimitedError) {
 *     console.warn(`Rate limited. Retry after ${err.retryAfter ?? "unknown"}s`);
 *     setTimeout(refetch, (err.retryAfter ?? 5) * 1000);
 *     return;
 *   }
 *   throw err;
 * }
 * ```
 */
export class RateLimitedError extends StellarHookError {
  /** The `Retry-After` header value in seconds, if the server provided one. */
  public readonly retryAfter: number | undefined;
  /** The Horizon or Soroban RPC URL that returned the 429. */
  public readonly endpoint: string | undefined;

  constructor(
    message = "Rate limit exceeded (HTTP 429). Please retry after the indicated delay.",
    options?: { retryAfter?: number; endpoint?: string; cause?: unknown; context?: Record<string, unknown> }
  ) {
    super(message, {
      code: ErrorCode.RATE_LIMITED,
      cause: options?.cause,
      context: { ...options?.context, retryAfter: options?.retryAfter, endpoint: options?.endpoint },
    });
    this.name = "RateLimitedError";
    this.retryAfter = options?.retryAfter;
    this.endpoint = options?.endpoint;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, RateLimitedError);
    }
  }
}

// ─── SimulationError ──────────────────────────────────────────────────────────

/**
 * Thrown when a Soroban transaction simulation fails to produce a usable result.
 *
 * Extends {@link StellarHookError} with a fixed `code` of `ErrorCode.SIMULATION_ERROR` and
 * an optional `errorCode` carrying the RPC-level error code, when available.
 *
 * @example
 * ```ts
 * try {
 *   await simulate("transfer", [from, to, amount]);
 * } catch (err) {
 *   if (err instanceof SimulationError || (err instanceof StellarHookError && err.code === ErrorCode.SIMULATION_ERROR)) {
 *     console.error("Simulation failed:", err.errorCode, err.message);
 *   }
 * }
 * ```
 */
export class SimulationError extends StellarHookError {
  /** RPC-level error code (e.g. `"host_error"`, `"txn_failed"`) when available. */
  public readonly errorCode: string | undefined;
  /** Soroban diagnostic events returned with a failed simulation (#1376). */
  public readonly diagnosticEvents: unknown[] | undefined;

  constructor(
    message: string,
    options?: {
      cause?: unknown;
      errorCode?: string;
      context?: Record<string, unknown>;
      diagnosticEvents?: unknown[];
      txHash?: string;
      resultXdr?: string;
    }
  ) {
    super(message, {
      code: ErrorCode.SIMULATION_ERROR,
      cause: options?.cause,
      context: {
        ...options?.context,
        errorCode: options?.errorCode,
        ...(options?.diagnosticEvents !== undefined
          ? { diagnosticEvents: options.diagnosticEvents }
          : {}),
      },
      txHash: options?.txHash,
      resultXdr: options?.resultXdr,
    });
    this.name = "SimulationError";
    this.errorCode = options?.errorCode;
    this.diagnosticEvents =
      options?.diagnosticEvents ??
      (Array.isArray(options?.context?.diagnosticEvents)
        ? options.context.diagnosticEvents
        : undefined);
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, SimulationError);
    }
  }
}

// ─── User Rejection Detection ────────────────────────────────────────────────────

/**
 * Patterns that indicate a user deliberately rejected or cancelled a wallet
 * interaction rather than encountering a technical failure.
 *
 * These are matched case-insensitively against the error message.
 */
const USER_REJECTION_PATTERNS = [
  /user\s*rejected/i,
  /user\s*denied/i,
  /user\s*declined/i,
  /user\s*cancelled/i,
  /user\s*canceled/i,
  /rejected\s*by\s*user/i,
  /denied\s*by\s*user/i,
  /transaction\s*rejected/i,
  /request\s*rejected/i,
  /access\s*denied/i,
  /permission\s*denied/i,
  /signing\s*rejected/i,
  /popup\s*closed/i,
  /user\s*closed/i,
];

/**
 * Checks whether an error message indicates the user deliberately rejected
 * or cancelled a wallet interaction.
 *
 * @param message - The error message to inspect.
 * @returns `true` if the message matches known user-rejection patterns.
 *
 * @example
 * ```ts
 * if (isUserRejectionMessage(error.message)) {
 *   throw new UserRejectedError(error.message, { cause: error });
 * }
 * ```
 */
export function isUserRejectionMessage(message: string): boolean {
  if (!message) return false;
  return USER_REJECTION_PATTERNS.some((pattern) => pattern.test(message));
}
