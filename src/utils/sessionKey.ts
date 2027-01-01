/**
 * @file sessionKey.ts
 * @description Core session key scope enforcement, transaction inspection,
 *   memory-by-default storage, and opt-in encrypted persistence helpers.
 *
 * Issues:
 * - #1238 — Add useSessionKey for creating scoped, temporary signing keys
 * - #1239 — Support permission scopes for session keys
 * - #1241 — Keep session keys in memory by default with opt-in persistence
 *
 * @package stellar-hooks
 * @license MIT
 */

import {
  Address,
  FeeBumpTransaction,
  StrKey,
  Transaction,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { ErrorCode, StellarHookError } from "./errors";
import { formatTokenAmount, parseTokenAmount } from "./tokenAmount";
import { resolveStorageItem, type StorageAdapter } from "./storageAdapter";

// ─── Constants ────────────────────────────────────────────────────────────────

/** Default session key lifetime (30 minutes). */
export const DEFAULT_SESSION_KEY_TTL_MS = 30 * 60 * 1000;

/** Default storage key used when opt-in persistence is enabled. */
export const DEFAULT_SESSION_KEY_STORAGE_KEY = "stellar-hooks:session-key";

const NATIVE_ASSET_KEY = "XLM";
const PBKDF2_ITERATIONS = 210_000;
const ENVELOPE_VERSION = 1;

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * Spend cap for a single asset.
 *
 * - `bigint` values are interpreted as raw base units (e.g. stroops, where `10_000_000n` = 1 XLM).
 * - `string` values are interpreted as decimal whole units with up to 7 fractional digits (e.g. `"5.5"` = 5.5 XLM).
 */
export interface SessionKeySpendLimit {
  /**
   * Asset identifier: `"XLM"` / `"native"` for native lumens, `"CODE:ISSUER"` for
   * classic Stellar assets, or a Soroban token contract ID (`C...`).
   * Defaults to `"XLM"`.
   */
  asset?: string;
  /** Maximum amount allowed in a single transaction. */
  maxPerTx?: bigint | string;
  /** Maximum cumulative amount allowed across the entire session. */
  maxTotal?: bigint | string;
}

/**
 * Permission rule for a single Soroban contract.
 */
export interface SessionKeyContractPermission {
  /** Soroban contract ID (`C...`). */
  contractId: string;
  /**
   * Optional allowlist of method names permitted on this contract.
   * When omitted or empty, any method on this contract is allowed (unless
   * restricted by the top-level `methods` allowlist).
   */
  methods?: string[];
}

/**
 * Permission scope restricting what a session key is allowed to sign.
 *
 * When a transaction or contract invocation violates any rule in this scope,
 * the session key refuses to sign it and throws a `SessionKeyScopeError`.
 */
export interface SessionKeyScope {
  /**
   * Allowed Soroban contracts. Entries may be plain contract IDs (`"C..."`) or
   * `{ contractId, methods }` objects with per-contract method allowlists.
   */
  contracts?: Array<string | SessionKeyContractPermission>;
  /**
   * Global allowlist of Soroban contract method names.
   * Applies to any contract entry that does not specify its own `methods` list.
   */
  methods?: string[];
  /**
   * Per-asset spend caps (per transaction and/or cumulative across the session).
   */
  spendLimits?: SessionKeySpendLimit[];
  /**
   * Shorthand cumulative native XLM spend cap across the session.
   * `bigint` is stroops; `string` is decimal XLM (e.g. `"25"`).
   */
  maxSpend?: bigint | string;
  /**
   * Shorthand per-transaction native XLM spend cap.
   * `bigint` is stroops; `string` is decimal XLM (e.g. `"5"`).
   */
  maxSpendPerTx?: bigint | string;
  /**
   * Whether classic Stellar payment operations (`payment`, `pathPaymentStrictSend`,
   * `pathPaymentStrictReceive`) are permitted.
   * Defaults to `false` when `contracts` is specified, or `true` otherwise.
   */
  allowClassicPayments?: boolean;
  /**
   * Maximum total number of transactions this session key may sign.
   */
  maxTransactions?: number;
}

/**
 * Runtime usage counters tracked for an active session key.
 */
export interface SessionKeyUsage {
  /** Number of transactions signed so far in this session. */
  transactionCount: number;
  /** Cumulative spend per normalized asset key, stored as base-unit decimal strings. */
  spentByAsset: Record<string, string>;
}

/**
 * Where session keys are stored.
 *
 * - `"memory"` (default): kept strictly in an in-memory `Map`. Never written to disk or Web Storage.
 * - `"sessionStorage"`: opt-in persistence scoped to the current browser tab.
 * - `"localStorage"`: opt-in persistence across browser tabs/reloads.
 * - `"custom"`: opt-in persistence backed by a caller-supplied `StorageAdapter`.
 */
export type SessionKeyPersistenceMode =
  | "memory"
  | "sessionStorage"
  | "localStorage"
  | "custom";

/**
 * Configuration for session key storage and at-rest protection.
 *
 * By default (`mode: "memory"`), session keys never leave process memory.
 */
export interface SessionKeyPersistenceOptions {
  /** Storage backend. Defaults to `"memory"`. */
  mode?: SessionKeyPersistenceMode;
  /** Custom `StorageAdapter` (required when `mode === "custom"`). */
  storage?: StorageAdapter;
  /** Key used in the backing store. Defaults to `"stellar-hooks:session-key"`. */
  storageKey?: string;
  /**
   * Optional passphrase used to encrypt/decrypt persisted session payloads at rest
   * via Web Crypto (`PBKDF2-SHA256` + `AES-GCM-256`).
   */
  passphrase?: string;
  /**
   * Optional custom encryption function for persisted payloads at rest.
   * Takes priority over `passphrase` when both are provided.
   */
  encrypt?: (plaintext: string) => Promise<string> | string;
  /**
   * Optional custom decryption function matching `encrypt`.
   */
  decrypt?: (ciphertext: string) => Promise<string> | string;
}

/**
 * Public metadata for an active session key.
 * Intentionally omits the raw Ed25519 secret key to prevent accidental exposure in UI state or logs.
 */
export interface SessionKeyInfo {
  /** Ephemeral Ed25519 public key (`G...`) authorized to sign for `ownerPublicKey`. */
  publicKey: string;
  /** Connected wallet public key (`G...`) that authorized this session key. */
  ownerPublicKey: string;
  /** Network name (e.g. `"testnet"`, `"mainnet"`). */
  network: string;
  /** Network passphrase the session was created on. */
  networkPassphrase: string;
  /** Unix timestamp (ms) when the session was created. */
  createdAt: number;
  /** Unix timestamp (ms) when the session expires. */
  expiresAt: number;
  /** Active permission scope enforced before signing. */
  scope: SessionKeyScope;
  /** Current usage counters (tx count and cumulative spend per asset). */
  usage: SessionKeyUsage;
  /** Persistence mode active for this session. */
  persistenceMode: SessionKeyPersistenceMode;
  /** Signer weight added on-chain (for classic account authorization). */
  signerWeight: number;
  /** Whether the session has been revoked. */
  revoked: boolean;
}

/**
 * Internal stored session record including the ephemeral Ed25519 secret key.
 */
export interface SessionKeyRecord extends SessionKeyInfo {
  /** Ephemeral Ed25519 secret seed (`S...`). Never exposed on `SessionKeyInfo`. */
  secretKey: string;
}

export type SessionKeyScopeViolationCode =
  | "EXPIRED"
  | "REVOKED"
  | "CONTRACT_NOT_ALLOWED"
  | "METHOD_NOT_ALLOWED"
  | "SPEND_LIMIT_EXCEEDED"
  | "TX_LIMIT_EXCEEDED"
  | "OPERATION_NOT_ALLOWED"
  | "INVALID_TRANSACTION";

export type SessionKeyScopeCheckResult =
  | {
      allowed: true;
      spendByAsset: Record<string, bigint>;
    }
  | {
      allowed: false;
      code: SessionKeyScopeViolationCode;
      reason: string;
    };

export interface SessionKeyInvocationCheck {
  contractId: string;
  method: string;
  asset?: string;
  amount?: bigint | string;
}

/**
 * Error thrown when a transaction or invocation violates a session key's permission scope,
 * expiration, or revocation state.
 */
export class SessionKeyScopeError extends StellarHookError {
  public readonly violationCode: SessionKeyScopeViolationCode;

  constructor(
    violationCode: SessionKeyScopeViolationCode,
    message: string,
    context?: Record<string, unknown>,
  ) {
    super(message, {
      code: ErrorCode.VALIDATION_ERROR,
      context: { violationCode, ...context },
    });
    this.name = "SessionKeyScopeError";
    this.violationCode = violationCode;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, SessionKeyScopeError);
    }
  }
}

// ─── Scope Parsing & Validation ───────────────────────────────────────────────

/**
 * Normalizes an asset identifier to a canonical map key.
 */
export function normalizeSessionAssetKey(asset?: string): string {
  if (!asset) return NATIVE_ASSET_KEY;
  const trimmed = asset.trim();
  if (!trimmed || trimmed.toLowerCase() === "native" || trimmed.toUpperCase() === "XLM") {
    return NATIVE_ASSET_KEY;
  }
  return trimmed;
}

/**
 * Parses a spend limit or amount into raw base units (`bigint`).
 *
 * - `bigint` is returned directly as base units (stroops).
 * - `string` is parsed as decimal whole units with 7 fractional digits (Stellar standard).
 */
export function parseSessionAmount(amount: bigint | string): bigint {
  if (typeof amount === "bigint") {
    if (amount < 0n) {
      throw new StellarHookError("Session key amount must be non-negative", {
        code: ErrorCode.INVALID_PARAMETERS,
      });
    }
    return amount;
  }
  const parsed = parseTokenAmount(amount, 7);
  if (parsed < 0n) {
    throw new StellarHookError("Session key amount must be non-negative", {
      code: ErrorCode.INVALID_PARAMETERS,
    });
  }
  return parsed;
}

/**
 * Validates a `SessionKeyScope` definition before creating a session.
 * Throws `StellarHookError` with `ErrorCode.INVALID_PARAMETERS` on invalid configuration.
 */
export function validateSessionKeyScope(scope: SessionKeyScope): void {
  if (scope.contracts) {
    for (const entry of scope.contracts) {
      const contractId = typeof entry === "string" ? entry : entry.contractId;
      if (!contractId || !StrKey.isValidContract(contractId)) {
        throw new StellarHookError(
          `Invalid contract ID in session key scope: "${contractId}"`,
          { code: ErrorCode.INVALID_CONTRACT_ID, context: { contractId } },
        );
      }
      if (typeof entry !== "string" && entry.methods) {
        for (const m of entry.methods) {
          if (!m || typeof m !== "string") {
            throw new StellarHookError(
              `Invalid method name in session key scope for contract "${contractId}"`,
              { code: ErrorCode.INVALID_PARAMETERS },
            );
          }
        }
      }
    }
  }

  if (scope.methods) {
    for (const m of scope.methods) {
      if (!m || typeof m !== "string") {
        throw new StellarHookError("Invalid method name in session key scope", {
          code: ErrorCode.INVALID_PARAMETERS,
        });
      }
    }
  }

  if (scope.maxTransactions !== undefined) {
    if (!Number.isInteger(scope.maxTransactions) || scope.maxTransactions <= 0) {
      throw new StellarHookError("maxTransactions must be a positive integer", {
        code: ErrorCode.INVALID_PARAMETERS,
      });
    }
  }

  if (scope.maxSpend !== undefined) {
    parseSessionAmount(scope.maxSpend);
  }
  if (scope.maxSpendPerTx !== undefined) {
    parseSessionAmount(scope.maxSpendPerTx);
  }
  if (scope.maxSpend !== undefined && scope.maxSpendPerTx !== undefined) {
    if (parseSessionAmount(scope.maxSpendPerTx) > parseSessionAmount(scope.maxSpend)) {
      throw new StellarHookError("maxSpendPerTx cannot exceed maxSpend", {
        code: ErrorCode.INVALID_PARAMETERS,
      });
    }
  }

  if (scope.spendLimits) {
    for (const limit of scope.spendLimits) {
      const perTx = limit.maxPerTx !== undefined ? parseSessionAmount(limit.maxPerTx) : undefined;
      const total = limit.maxTotal !== undefined ? parseSessionAmount(limit.maxTotal) : undefined;
      if (perTx !== undefined && total !== undefined && perTx > total) {
        throw new StellarHookError(
          `maxPerTx cannot exceed maxTotal for asset "${normalizeSessionAssetKey(limit.asset)}"`,
          { code: ErrorCode.INVALID_PARAMETERS },
        );
      }
    }
  }
}

/**
 * Builds an empty initial `SessionKeyUsage` object.
 */
export function createEmptySessionUsage(): SessionKeyUsage {
  return {
    transactionCount: 0,
    spentByAsset: {},
  };
}

/**
 * Strips the secret key from a `SessionKeyRecord` to produce safe public `SessionKeyInfo`.
 */
export function toSessionKeyInfo(record: SessionKeyRecord): SessionKeyInfo {
  const { secretKey: _secretKey, ...info } = record;
  void _secretKey;
  return info;
}

// ─── Transaction Inspection & Scope Checking ──────────────────────────────────

export interface InspectedContractCall {
  contractId: string;
  method: string;
  /** Extracted transfer/spend amount if the method is a standard token transfer/approve/burn. */
  spendAmount?: bigint;
}

export interface InspectedTransaction {
  contractCalls: InspectedContractCall[];
  classicPayments: Array<{ assetKey: string; amount: bigint }>;
  otherOperations: string[];
}

const TOKEN_SPEND_METHODS = new Set(["transfer", "transfer_from", "burn", "approve"]);

function extractTokenSpendAmount(method: string, args: xdr.ScVal[]): bigint | undefined {
  if (!TOKEN_SPEND_METHODS.has(method)) return undefined;
  // SEP-41 signatures:
  // transfer(from, to, amount) -> arg[2]
  // transfer_from(spender, from, to, amount) -> arg[3]
  // approve(from, spender, amount, live_until) -> arg[2]
  // burn(from, amount) -> arg[1]
  const amountIndex =
    method === "transfer_from" ? 3 : method === "burn" ? 1 : 2;
  const candidate = args[amountIndex];
  if (!candidate) return undefined;
  try {
    const native = scValToNative(candidate);
    if (typeof native === "bigint" && native >= 0n) return native;
    if (typeof native === "number" && Number.isFinite(native) && native >= 0) {
      return BigInt(Math.trunc(native));
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function classicAssetKey(asset: { code?: string; issuer?: string; isNative?: () => boolean }): string {
  if (typeof asset.isNative === "function" && asset.isNative()) {
    return NATIVE_ASSET_KEY;
  }
  if (!asset.issuer || asset.code === "XLM") {
    return NATIVE_ASSET_KEY;
  }
  return `${asset.code}:${asset.issuer}`;
}

/**
 * Inspects a Stellar transaction XDR and extracts all contract invocations,
 * classic payment spends, and any other operation types for scope verification.
 */
export function inspectTransactionForScope(
  txXdr: string,
  networkPassphrase: string,
): InspectedTransaction {
  const parsed = TransactionBuilder.fromXDR(txXdr, networkPassphrase);
  const innerTx: Transaction =
    parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;

  const contractCalls: InspectedContractCall[] = [];
  const classicPayments: Array<{ assetKey: string; amount: bigint }> = [];
  const otherOperations: string[] = [];

  for (const op of innerTx.operations) {
    if (op.type === "invokeHostFunction") {
      const hostFn = (op as { func?: xdr.HostFunction }).func;
      if (
        hostFn &&
        hostFn.switch().name === "hostFunctionTypeInvokeContract"
      ) {
        const invokeArgs = hostFn.invokeContract();
        const contractId = Address.fromScAddress(
          invokeArgs.contractAddress(),
        ).toString();
        const method = invokeArgs.functionName().toString();
        const spendAmount = extractTokenSpendAmount(method, invokeArgs.args());
        contractCalls.push({
          contractId,
          method,
          ...(spendAmount !== undefined && { spendAmount }),
        });
      } else {
        otherOperations.push("invokeHostFunction:non-contract");
      }
    } else if (op.type === "payment") {
      const paymentOp = op as {
        asset: { code?: string; issuer?: string; isNative?: () => boolean };
        amount: string;
      };
      classicPayments.push({
        assetKey: classicAssetKey(paymentOp.asset),
        amount: parseTokenAmount(paymentOp.amount, 7),
      });
    } else if (op.type === "pathPaymentStrictSend") {
      const ppOp = op as {
        sendAsset: { code?: string; issuer?: string; isNative?: () => boolean };
        sendAmount: string;
      };
      classicPayments.push({
        assetKey: classicAssetKey(ppOp.sendAsset),
        amount: parseTokenAmount(ppOp.sendAmount, 7),
      });
    } else if (op.type === "pathPaymentStrictReceive") {
      const ppOp = op as {
        sendAsset: { code?: string; issuer?: string; isNative?: () => boolean };
        sendMax: string;
      };
      classicPayments.push({
        assetKey: classicAssetKey(ppOp.sendAsset),
        amount: parseTokenAmount(ppOp.sendMax, 7),
      });
    } else {
      otherOperations.push(op.type);
    }
  }

  return { contractCalls, classicPayments, otherOperations };
}

interface NormalizedSpendLimits {
  byAsset: Map<string, { maxPerTx?: bigint; maxTotal?: bigint }>;
}

function normalizeSpendLimits(scope: SessionKeyScope): NormalizedSpendLimits {
  const byAsset = new Map<string, { maxPerTx?: bigint; maxTotal?: bigint }>();

  if (scope.maxSpend !== undefined || scope.maxSpendPerTx !== undefined) {
    byAsset.set(NATIVE_ASSET_KEY, {
      ...(scope.maxSpendPerTx !== undefined && {
        maxPerTx: parseSessionAmount(scope.maxSpendPerTx),
      }),
      ...(scope.maxSpend !== undefined && {
        maxTotal: parseSessionAmount(scope.maxSpend),
      }),
    });
  }

  if (scope.spendLimits) {
    for (const limit of scope.spendLimits) {
      const key = normalizeSessionAssetKey(limit.asset);
      const existing = byAsset.get(key) ?? {};
      byAsset.set(key, {
        ...existing,
        ...(limit.maxPerTx !== undefined && {
          maxPerTx: parseSessionAmount(limit.maxPerTx),
        }),
        ...(limit.maxTotal !== undefined && {
          maxTotal: parseSessionAmount(limit.maxTotal),
        }),
      });
    }
  }

  return { byAsset };
}

function buildContractRules(
  scope: SessionKeyScope,
): Map<string, Set<string> | null> | null {
  if (!scope.contracts || scope.contracts.length === 0) {
    return null;
  }
  const rules = new Map<string, Set<string> | null>();
  const globalMethods =
    scope.methods && scope.methods.length > 0 ? new Set(scope.methods) : null;

  for (const entry of scope.contracts) {
    if (typeof entry === "string") {
      rules.set(entry, globalMethods);
    } else {
      const methodSet =
        entry.methods && entry.methods.length > 0
          ? new Set(entry.methods)
          : globalMethods;
      rules.set(entry.contractId, methodSet);
    }
  }
  return rules;
}

function checkSpendCaps(
  scope: SessionKeyScope,
  usage: SessionKeyUsage,
  txSpendByAsset: Record<string, bigint>,
): SessionKeyScopeCheckResult {
  const { byAsset } = normalizeSpendLimits(scope);
  if (byAsset.size === 0) {
    return { allowed: true, spendByAsset: txSpendByAsset };
  }

  for (const [assetKey, txAmount] of Object.entries(txSpendByAsset)) {
    if (txAmount <= 0n) continue;
    const rule = byAsset.get(assetKey);
    if (!rule) continue;

    if (rule.maxPerTx !== undefined && txAmount > rule.maxPerTx) {
      return {
        allowed: false,
        code: "SPEND_LIMIT_EXCEEDED",
        reason: `Transaction spend of ${txAmount.toString()} base units for ${assetKey} exceeds per-transaction limit of ${rule.maxPerTx.toString()}.`,
      };
    }

    if (rule.maxTotal !== undefined) {
      const alreadySpent = BigInt(usage.spentByAsset[assetKey] ?? "0");
      if (alreadySpent + txAmount > rule.maxTotal) {
        return {
          allowed: false,
          code: "SPEND_LIMIT_EXCEEDED",
          reason: `Cumulative spend of ${(alreadySpent + txAmount).toString()} base units for ${assetKey} exceeds session limit of ${rule.maxTotal.toString()}.`,
        };
      }
    }
  }

  return { allowed: true, spendByAsset: txSpendByAsset };
}

/**
 * Checks whether a session key is permitted to sign a given Stellar transaction XDR.
 */
export function checkSessionKeyScope(
  session: SessionKeyInfo,
  txXdr: string,
  networkPassphrase: string,
  now = Date.now(),
): SessionKeyScopeCheckResult {
  if (session.revoked) {
    return {
      allowed: false,
      code: "REVOKED",
      reason: "Session key has been revoked.",
    };
  }

  if (now >= session.expiresAt) {
    return {
      allowed: false,
      code: "EXPIRED",
      reason: "Session key has expired.",
    };
  }

  const { scope, usage } = session;

  if (
    scope.maxTransactions !== undefined &&
    usage.transactionCount >= scope.maxTransactions
  ) {
    return {
      allowed: false,
      code: "TX_LIMIT_EXCEEDED",
      reason: `Session key reached its transaction limit of ${scope.maxTransactions}.`,
    };
  }

  let inspected: InspectedTransaction;
  try {
    inspected = inspectTransactionForScope(txXdr, networkPassphrase);
  } catch (err) {
    return {
      allowed: false,
      code: "INVALID_TRANSACTION",
      reason: `Unable to parse transaction XDR: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const contractRules = buildContractRules(scope);
  const globalMethods =
    scope.methods && scope.methods.length > 0 ? new Set(scope.methods) : null;
  const allowClassicPayments =
    scope.allowClassicPayments ?? (contractRules === null);

  // Scoped session keys must not sign arbitrary account-level operations (e.g. setOptions, accountMerge)
  if (inspected.otherOperations.length > 0) {
    return {
      allowed: false,
      code: "OPERATION_NOT_ALLOWED",
      reason: `Operation(s) not permitted by session key scope: ${inspected.otherOperations.join(", ")}.`,
    };
  }

  if (inspected.classicPayments.length > 0 && !allowClassicPayments) {
    return {
      allowed: false,
      code: "OPERATION_NOT_ALLOWED",
      reason: "Classic payment operations are not permitted by this session key scope.",
    };
  }

  const txSpendByAsset: Record<string, bigint> = {};

  for (const call of inspected.contractCalls) {
    if (contractRules) {
      if (!contractRules.has(call.contractId)) {
        return {
          allowed: false,
          code: "CONTRACT_NOT_ALLOWED",
          reason: `Contract "${call.contractId}" is not in the session key's allowed contracts.`,
        };
      }
      const allowedMethods = contractRules.get(call.contractId);
      if (allowedMethods && !allowedMethods.has(call.method)) {
        return {
          allowed: false,
          code: "METHOD_NOT_ALLOWED",
          reason: `Method "${call.method}" is not allowed on contract "${call.contractId}".`,
        };
      }
    } else if (globalMethods && !globalMethods.has(call.method)) {
      return {
        allowed: false,
        code: "METHOD_NOT_ALLOWED",
        reason: `Method "${call.method}" is not in the session key's allowed methods.`,
      };
    }

    if (call.spendAmount !== undefined && call.spendAmount > 0n) {
      txSpendByAsset[call.contractId] =
        (txSpendByAsset[call.contractId] ?? 0n) + call.spendAmount;
    }
  }

  for (const payment of inspected.classicPayments) {
    txSpendByAsset[payment.assetKey] =
      (txSpendByAsset[payment.assetKey] ?? 0n) + payment.amount;
  }

  return checkSpendCaps(scope, usage, txSpendByAsset);
}

/**
 * Checks whether a direct Soroban contract invocation is allowed under a session key's scope.
 */
export function checkInvocationScope(
  session: SessionKeyInfo,
  invocation: SessionKeyInvocationCheck,
  now = Date.now(),
): SessionKeyScopeCheckResult {
  if (session.revoked) {
    return {
      allowed: false,
      code: "REVOKED",
      reason: "Session key has been revoked.",
    };
  }

  if (now >= session.expiresAt) {
    return {
      allowed: false,
      code: "EXPIRED",
      reason: "Session key has expired.",
    };
  }

  const { scope, usage } = session;

  if (
    scope.maxTransactions !== undefined &&
    usage.transactionCount >= scope.maxTransactions
  ) {
    return {
      allowed: false,
      code: "TX_LIMIT_EXCEEDED",
      reason: `Session key reached its transaction limit of ${scope.maxTransactions}.`,
    };
  }

  const contractRules = buildContractRules(scope);
  const globalMethods =
    scope.methods && scope.methods.length > 0 ? new Set(scope.methods) : null;

  if (contractRules) {
    if (!contractRules.has(invocation.contractId)) {
      return {
        allowed: false,
        code: "CONTRACT_NOT_ALLOWED",
        reason: `Contract "${invocation.contractId}" is not in the session key's allowed contracts.`,
      };
    }
    const allowedMethods = contractRules.get(invocation.contractId);
    if (allowedMethods && !allowedMethods.has(invocation.method)) {
      return {
        allowed: false,
        code: "METHOD_NOT_ALLOWED",
        reason: `Method "${invocation.method}" is not allowed on contract "${invocation.contractId}".`,
      };
    }
  } else if (globalMethods && !globalMethods.has(invocation.method)) {
    return {
      allowed: false,
      code: "METHOD_NOT_ALLOWED",
      reason: `Method "${invocation.method}" is not in the session key's allowed methods.`,
    };
  }

  const txSpendByAsset: Record<string, bigint> = {};
  if (invocation.amount !== undefined) {
    const assetKey = normalizeSessionAssetKey(invocation.asset ?? invocation.contractId);
    txSpendByAsset[assetKey] = parseSessionAmount(invocation.amount);
  }

  return checkSpendCaps(scope, usage, txSpendByAsset);
}

/**
 * Returns a new `SessionKeyUsage` object reflecting one additional signed transaction
 * and its associated asset spend amounts.
 */
export function applySessionKeyUsage(
  usage: SessionKeyUsage,
  spendByAsset: Record<string, bigint>,
): SessionKeyUsage {
  const nextSpent: Record<string, string> = { ...usage.spentByAsset };
  for (const [assetKey, delta] of Object.entries(spendByAsset)) {
    if (delta <= 0n) continue;
    const prev = BigInt(nextSpent[assetKey] ?? "0");
    nextSpent[assetKey] = (prev + delta).toString();
  }
  return {
    transactionCount: usage.transactionCount + 1,
    spentByAsset: nextSpent,
  };
}

// ─── Memory-by-Default Store & Opt-in Encrypted Persistence (#1241) ──────────

/**
 * Module-level in-memory store. Keys live strictly in JS heap memory and are
 * automatically lost when the tab/process closes or when cleared/expired.
 */
const memorySessionStore = new Map<string, SessionKeyRecord>();

export function clearAllMemorySessionKeys(): void {
  memorySessionStore.clear();
}

interface PersistedSessionEnvelope {
  v: number;
  encrypted: boolean;
  alg?: "AES-GCM-256";
  kdf?: "PBKDF2-SHA256";
  iterations?: number;
  salt?: string;
  iv?: string;
  payload: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new StellarHookError(
      "Web Crypto API (crypto.subtle) is unavailable in this environment for session key encryption.",
      { code: ErrorCode.UNSUPPORTED_OPERATION },
    );
  }
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts a serialized session payload using PBKDF2-SHA256 key derivation and AES-GCM-256.
 * Suitable for protecting opt-in persisted session keys at rest.
 */
export async function encryptSessionPayload(
  plaintext: string,
  passphrase: string,
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new StellarHookError(
      "Web Crypto API (crypto.subtle) is unavailable in this environment for session key encryption.",
      { code: ErrorCode.UNSUPPORTED_OPERATION },
    );
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    encoded,
  );

  const envelope: PersistedSessionEnvelope = {
    v: ENVELOPE_VERSION,
    encrypted: true,
    alg: "AES-GCM-256",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    payload: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
  return JSON.stringify(envelope);
}

/**
 * Decrypts a `PersistedSessionEnvelope` JSON string created by `encryptSessionPayload`.
 */
export async function decryptSessionPayload(
  envelopeJson: string,
  passphrase: string,
): Promise<string> {
  const envelope = JSON.parse(envelopeJson) as PersistedSessionEnvelope;
  if (!envelope.encrypted || !envelope.salt || !envelope.iv) {
    throw new StellarHookError("Persisted session payload is not encrypted.", {
      code: ErrorCode.VALIDATION_ERROR,
    });
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new StellarHookError(
      "Web Crypto API (crypto.subtle) is unavailable in this environment for session key decryption.",
      { code: ErrorCode.UNSUPPORTED_OPERATION },
    );
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.payload);
  const key = await deriveAesKey(
    passphrase,
    salt,
    envelope.iterations ?? PBKDF2_ITERATIONS,
  );
  const plainBuffer = await subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext as BufferSource,
  );
  return new TextDecoder().decode(plainBuffer);
}

function getWebStorageAdapter(kind: "sessionStorage" | "localStorage"): StorageAdapter | null {
  const target =
    kind === "sessionStorage"
      ? typeof sessionStorage !== "undefined"
        ? sessionStorage
        : undefined
      : typeof localStorage !== "undefined"
        ? localStorage
        : undefined;
  if (!target) return null;
  return {
    getItem: (key) => {
      try {
        return target.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      try {
        target.setItem(key, value);
      } catch {
        /* ignore quota / private mode errors */
      }
    },
    removeItem: (key) => {
      try {
        target.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

function resolvePersistenceAdapter(
  persistence?: SessionKeyPersistenceOptions,
): { mode: SessionKeyPersistenceMode; storageKey: string; adapter: StorageAdapter | null } {
  const mode: SessionKeyPersistenceMode = persistence?.mode ?? "memory";
  const storageKey = persistence?.storageKey ?? DEFAULT_SESSION_KEY_STORAGE_KEY;

  if (mode === "memory") {
    return { mode, storageKey, adapter: null };
  }
  if (mode === "custom") {
    if (!persistence?.storage) {
      throw new StellarHookError(
        'Session key persistence mode "custom" requires a StorageAdapter in `persistence.storage`.',
        { code: ErrorCode.INVALID_PARAMETERS },
      );
    }
    return { mode, storageKey, adapter: persistence.storage };
  }
  return { mode, storageKey, adapter: getWebStorageAdapter(mode) };
}

function serializeScopeForJson(scope: SessionKeyScope): SessionKeyScope {
  return {
    ...scope,
    ...(scope.maxSpend !== undefined && {
      maxSpend:
        typeof scope.maxSpend === "bigint"
          ? formatTokenAmount(scope.maxSpend, 7)
          : scope.maxSpend,
    }),
    ...(scope.maxSpendPerTx !== undefined && {
      maxSpendPerTx:
        typeof scope.maxSpendPerTx === "bigint"
          ? formatTokenAmount(scope.maxSpendPerTx, 7)
          : scope.maxSpendPerTx,
    }),
    ...(scope.spendLimits && {
      spendLimits: scope.spendLimits.map((l) => ({
        ...l,
        ...(l.maxPerTx !== undefined && {
          maxPerTx:
            typeof l.maxPerTx === "bigint"
              ? formatTokenAmount(l.maxPerTx, 7)
              : l.maxPerTx,
        }),
        ...(l.maxTotal !== undefined && {
          maxTotal:
            typeof l.maxTotal === "bigint"
              ? formatTokenAmount(l.maxTotal, 7)
              : l.maxTotal,
        }),
      })),
    }),
  };
}

/**
 * Stores a `SessionKeyRecord` in memory and, ONLY if opt-in persistence is configured,
 * writes it to the selected storage backend (encrypted when `encrypt` or `passphrase` is provided).
 */
export async function saveSessionKeyRecord(
  record: SessionKeyRecord,
  persistence?: SessionKeyPersistenceOptions,
): Promise<void> {
  const { mode, storageKey, adapter } = resolvePersistenceAdapter(persistence);
  memorySessionStore.set(storageKey, record);

  if (mode === "memory" || !adapter) {
    return;
  }

  const serializable: SessionKeyRecord = {
    ...record,
    scope: serializeScopeForJson(record.scope),
  };
  const plaintext = JSON.stringify(serializable);

  let serialized: string;
  if (persistence?.encrypt) {
    const encryptedPayload = await persistence.encrypt(plaintext);
    const envelope: PersistedSessionEnvelope = {
      v: ENVELOPE_VERSION,
      encrypted: true,
      payload: encryptedPayload,
    };
    serialized = JSON.stringify(envelope);
  } else if (persistence?.passphrase) {
    serialized = await encryptSessionPayload(plaintext, persistence.passphrase);
  } else {
    const envelope: PersistedSessionEnvelope = {
      v: ENVELOPE_VERSION,
      encrypted: false,
      payload: plaintext,
    };
    serialized = JSON.stringify(envelope);
  }

  await adapter.setItem(storageKey, serialized);
}

/**
 * Loads a `SessionKeyRecord` from memory or, if opt-in persistence is enabled,
 * from the configured storage backend. Automatically discards expired or revoked records.
 */
export async function loadSessionKeyRecord(
  persistence?: SessionKeyPersistenceOptions,
  now = Date.now(),
): Promise<SessionKeyRecord | null> {
  const { mode, storageKey, adapter } = resolvePersistenceAdapter(persistence);

  const cached = memorySessionStore.get(storageKey);
  if (cached) {
    if (cached.revoked || now >= cached.expiresAt) {
      await removeSessionKeyRecord(persistence);
      return null;
    }
    return cached;
  }

  if (mode === "memory" || !adapter) {
    return null;
  }

  const raw = await resolveStorageItem(adapter, storageKey);
  if (!raw) return null;

  try {
    const envelope = JSON.parse(raw) as PersistedSessionEnvelope;
    let plaintext: string;

    if (envelope.encrypted) {
      if (persistence?.decrypt) {
        plaintext = await persistence.decrypt(envelope.payload);
      } else if (persistence?.passphrase) {
        plaintext = await decryptSessionPayload(raw, persistence.passphrase);
      } else {
        return null;
      }
    } else {
      plaintext = envelope.payload;
    }

    const record = JSON.parse(plaintext) as SessionKeyRecord;
    if (
      !record ||
      typeof record.secretKey !== "string" ||
      typeof record.publicKey !== "string" ||
      record.revoked ||
      now >= record.expiresAt
    ) {
      await removeSessionKeyRecord(persistence);
      return null;
    }

    memorySessionStore.set(storageKey, record);
    return record;
  } catch {
    return null;
  }
}

/**
 * Removes a `SessionKeyRecord` from memory and (if opted in) from the backing store.
 */
export async function removeSessionKeyRecord(
  persistence?: SessionKeyPersistenceOptions,
): Promise<void> {
  const { mode, storageKey, adapter } = resolvePersistenceAdapter(persistence);
  memorySessionStore.delete(storageKey);

  if (mode !== "memory" && adapter) {
    await adapter.removeItem(storageKey);
  }
}
