/**
 * @file useSessionKey.ts
 * @description React hook for creating and managing scoped, short-lived session signing keys
 *   authorized to act for the connected Stellar account without prompting the wallet on every action.
 *
 * Issues:
 * - #1238 — Add useSessionKey for creating scoped, temporary signing keys
 * - #1239 — Support permission scopes for session keys
 * - #1241 — Keep session keys in memory by default with opt-in persistence
 *
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { useWallet } from "./useWallet";
import type { WalletId } from "../wallets/types";
import { createHorizonServer } from "../utils/serverFactory";
import { ErrorCode, StellarHookError, WalletNotConnectedError } from "../utils/errors";
import {
  DEFAULT_SESSION_KEY_TTL_MS,
  SessionKeyScopeError,
  applySessionKeyUsage,
  checkInvocationScope,
  checkSessionKeyScope,
  createEmptySessionUsage,
  loadSessionKeyRecord,
  removeSessionKeyRecord,
  saveSessionKeyRecord,
  toSessionKeyInfo,
  validateSessionKeyScope,
  type SessionKeyInfo,
  type SessionKeyInvocationCheck,
  type SessionKeyPersistenceOptions,
  type SessionKeyRecord,
  type SessionKeyScope,
  type SessionKeyScopeCheckResult,
} from "../utils/sessionKey";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AuthorizeSessionParams {
  /** Ephemeral Ed25519 public key (`G...`) generated for this session. */
  sessionPublicKey: string;
  /** Connected wallet public key (`G...`) authorizing the session. */
  ownerPublicKey: string;
  /** Permission scope bound to this session key. */
  scope: SessionKeyScope;
  /** Unix timestamp (ms) when the session expires. */
  expiresAt: number;
  /** Network passphrase for the active Stellar network. */
  networkPassphrase: string;
  /** Signer weight configured for the session key. */
  signerWeight: number;
}

export interface RevokeSessionParams {
  /** Ephemeral Ed25519 public key (`G...`) being revoked. */
  sessionPublicKey: string;
  /** Connected wallet public key (`G...`) that owns the session. */
  ownerPublicKey: string;
  /** Network passphrase for the active Stellar network. */
  networkPassphrase: string;
}

export interface CreateSessionOverrides {
  /** Override the default permission scope for this session. */
  scope?: SessionKeyScope;
  /** Override the session lifetime in milliseconds. */
  ttlMs?: number;
  /** Override the signer weight when authorizing on a classic Stellar account. */
  signerWeight?: number;
  /** Override the transaction fee (in stroops) for the on-chain authorization tx. */
  fee?: string;
}

export interface UseSessionKeyOptions {
  /**
   * Default permission scope limiting which contracts, methods, and spend amounts
   * the session key is allowed to sign.
   */
  scope?: SessionKeyScope;
  /**
   * Session lifetime in milliseconds. Defaults to 30 minutes (`1_800_000`).
   */
  ttlMs?: number;
  /**
   * Signer weight added to the connected account during classic on-chain authorization.
   * Defaults to `1`.
   */
  signerWeight?: number;
  /**
   * Storage and at-rest protection configuration.
   * Defaults to `{ mode: "memory" }` — keys stay strictly in memory unless opted in.
   */
  persistence?: SessionKeyPersistenceOptions;
  /** Pre-select a wallet ID for signing the authorization/revocation transaction. */
  walletId?: WalletId;
  /** Silently restore the last-used wallet on mount. Default: `false`. */
  autoConnect?: boolean;
  /**
   * Optional custom authorization handler (e.g. for Soroban smart-account session
   * policy contracts instead of classic `setOptions` signer registration).
   */
  authorizeSession?: (params: AuthorizeSessionParams) => Promise<string | void>;
  /**
   * Optional custom revocation handler matching `authorizeSession`.
   */
  revokeSession?: (params: RevokeSessionParams) => Promise<string | void>;
  /** Called automatically when the active session expires and is wiped. */
  onExpired?: (session: SessionKeyInfo) => void;
  /** Called after the session is revoked. */
  onRevoked?: (session: SessionKeyInfo) => void;
  /** Called when creating, signing with, or revoking a session fails. */
  onError?: (error: StellarHookError) => void;
}

export interface UseSessionKeyReturn {
  /** Public metadata for the active session key (never exposes the raw secret key). */
  session: SessionKeyInfo | null;
  /** `true` when an unrevoked, non-expired session key is ready to sign. */
  isActive: boolean;
  /** `true` when the last session has expired. */
  isExpired: boolean;
  /** Milliseconds remaining until the session expires (`0` if inactive/expired). */
  remainingMs: number;
  /** `true` while generating and authorizing a new session key. */
  isCreating: boolean;
  /** `true` while revoking the session key on-chain. */
  isRevoking: boolean;
  /** `true` while signing a transaction with the session key. */
  isSigning: boolean;
  /** Most recent error, or `null`. */
  error: StellarHookError | null;
  /**
   * Generate a new ephemeral session keypair, authorize it for the connected account
   * (one wallet prompt), and store it in memory (or the opted-in persistence store).
   */
  createSession: (overrides?: CreateSessionOverrides) => Promise<SessionKeyInfo>;
  /**
   * Revoke the session key on-chain (unless `{ skipOnChain: true }`) and immediately
   * wipe the secret key from memory and any opt-in storage.
   */
  revokeSession: (opts?: { skipOnChain?: boolean; fee?: string }) => Promise<void>;
  /**
   * Sign a Stellar transaction XDR locally using the ephemeral session key without
   * prompting the wallet. Enforces expiration, revocation, and all permission scopes
   * before signing.
   */
  signTransaction: (
    txXdr: string,
    opts?: { networkPassphrase?: string },
  ) => Promise<string>;
  /**
   * Dry-run scope check for a transaction XDR without signing or mutating usage counters.
   */
  canSignTransaction: (
    txXdr: string,
    opts?: { networkPassphrase?: string },
  ) => SessionKeyScopeCheckResult;
  /**
   * Dry-run scope check for a specific contract invocation and optional spend amount.
   */
  canInvoke: (params: SessionKeyInvocationCheck) => SessionKeyScopeCheckResult;
  /**
   * Wipe the session key from local memory and opt-in storage without submitting an
   * on-chain revocation transaction.
   */
  clearLocalSession: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Creates and manages a scoped, short-lived Ed25519 session key authorized to sign
 * transactions for the connected Stellar account without a wallet prompt on each action.
 *
 * By default, session keys are stored strictly in memory (`persistence.mode = "memory"`)
 * and never written to `localStorage` or `sessionStorage`.
 *
 * @example
 * ```tsx
 * const { session, isActive, createSession, signTransaction, revokeSession } =
 *   useSessionKey({
 *     ttlMs: 15 * 60 * 1000,
 *     scope: {
 *       contracts: [{ contractId: GAME_CONTRACT_ID, methods: ["move", "attack"] }],
 *       maxSpend: "10",
 *     },
 *   });
 * ```
 */
export function useSessionKey(
  options: UseSessionKeyOptions = {},
): UseSessionKeyReturn {
  const {
    scope: defaultScope = {},
    ttlMs: defaultTtlMs = DEFAULT_SESSION_KEY_TTL_MS,
    signerWeight: defaultSignerWeight = 1,
    persistence,
    walletId,
    autoConnect = false,
    authorizeSession: customAuthorize,
    revokeSession: customRevoke,
    onExpired,
    onRevoked,
    onError,
  } = options;

  const { config, network, horizonHeaders } = useStellarContext();
  const wallet = useWallet({
    autoConnect,
    ...(walletId !== undefined && { walletId }),
  });

  const recordRef = useRef<SessionKeyRecord | null>(null);
  const [session, setSession] = useState<SessionKeyInfo | null>(null);
  const [isExpired, setIsExpired] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);
  const [isSigning, setIsSigning] = useState(false);
  const [error, setError] = useState<StellarHookError | null>(null);

  const persistenceKey = persistence?.storageKey;
  const persistenceMode = persistence?.mode ?? "memory";

  // Hydrate an existing non-expired session from memory (or opt-in persistence) on mount.
  useEffect(() => {
    let cancelled = false;
    void loadSessionKeyRecord(persistence).then((loaded) => {
      if (cancelled || !loaded) return;
      if (loaded.networkPassphrase !== config.networkPassphrase) return;
      recordRef.current = loaded;
      setSession(toSessionKeyInfo(loaded));
      setIsExpired(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistenceMode, persistenceKey, config.networkPassphrase]);

  // Automatically wipe the session key when its TTL elapses.
  useEffect(() => {
    if (!session || session.revoked) return;
    const msUntilExpiry = session.expiresAt - Date.now();
    if (msUntilExpiry <= 0) {
      const expiredInfo = session;
      recordRef.current = null;
      setSession(null);
      setIsExpired(true);
      void removeSessionKeyRecord(persistence);
      onExpired?.(expiredInfo);
      return;
    }

    const timer = setTimeout(() => {
      const expiredInfo = recordRef.current
        ? toSessionKeyInfo(recordRef.current)
        : session;
      recordRef.current = null;
      setSession(null);
      setIsExpired(true);
      void removeSessionKeyRecord(persistence);
      onExpired?.(expiredInfo);
    }, msUntilExpiry);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.publicKey, session?.expiresAt, session?.revoked]);

  const reportError = useCallback(
    (err: unknown, fallbackMessage: string): StellarHookError => {
      const wrapped =
        err instanceof StellarHookError
          ? err
          : StellarHookError.from(err, fallbackMessage);
      setError(wrapped);
      onError?.(wrapped);
      return wrapped;
    },
    [onError],
  );

  const createSession = useCallback(
    async (overrides: CreateSessionOverrides = {}): Promise<SessionKeyInfo> => {
      setError(null);
      setIsCreating(true);
      try {
        const ownerPublicKey = wallet.publicKey;
        if (!ownerPublicKey) {
          throw new WalletNotConnectedError(
            "Connect a wallet before creating a session key.",
          );
        }

        const effectiveScope = overrides.scope ?? defaultScope;
        validateSessionKeyScope(effectiveScope);

        const effectiveTtlMs = overrides.ttlMs ?? defaultTtlMs;
        if (!Number.isFinite(effectiveTtlMs) || effectiveTtlMs <= 0) {
          throw new StellarHookError("Session ttlMs must be a positive number.", {
            code: ErrorCode.INVALID_PARAMETERS,
          });
        }

        const effectiveWeight = overrides.signerWeight ?? defaultSignerWeight;
        if (
          !Number.isInteger(effectiveWeight) ||
          effectiveWeight < 1 ||
          effectiveWeight > 255
        ) {
          throw new StellarHookError(
            "Session signerWeight must be an integer between 1 and 255.",
            { code: ErrorCode.INVALID_PARAMETERS },
          );
        }

        const ephemeral = Keypair.random();
        const createdAt = Date.now();
        const expiresAt = createdAt + effectiveTtlMs;

        if (customAuthorize) {
          await customAuthorize({
            sessionPublicKey: ephemeral.publicKey(),
            ownerPublicKey,
            scope: effectiveScope,
            expiresAt,
            networkPassphrase: config.networkPassphrase,
            signerWeight: effectiveWeight,
          });
        } else {
          const server = createHorizonServer({
            horizonUrl: config.horizonUrl,
            headers: horizonHeaders,
          });
          const account = await server.loadAccount(ownerPublicKey);
          const tx = new TransactionBuilder(account, {
            fee: overrides.fee ?? BASE_FEE,
            networkPassphrase: config.networkPassphrase,
          })
            .addOperation(
              Operation.setOptions({
                signer: {
                  ed25519PublicKey: ephemeral.publicKey(),
                  weight: effectiveWeight,
                },
              }),
            )
            .setTimeout(180)
            .build();

          const signedXdr = await wallet.signTransaction(tx.toXDR(), {
            networkPassphrase: config.networkPassphrase,
            address: ownerPublicKey,
          });
          const signedTx = TransactionBuilder.fromXDR(
            signedXdr,
            config.networkPassphrase,
          );
          await server.submitTransaction(signedTx);
        }

        const record: SessionKeyRecord = {
          publicKey: ephemeral.publicKey(),
          secretKey: ephemeral.secret(),
          ownerPublicKey,
          network,
          networkPassphrase: config.networkPassphrase,
          createdAt,
          expiresAt,
          scope: effectiveScope,
          usage: createEmptySessionUsage(),
          persistenceMode,
          signerWeight: effectiveWeight,
          revoked: false,
        };

        await saveSessionKeyRecord(record, persistence);
        recordRef.current = record;
        const info = toSessionKeyInfo(record);
        setSession(info);
        setIsExpired(false);
        return info;
      } catch (err) {
        throw reportError(err, "Failed to create session key");
      } finally {
        setIsCreating(false);
      }
    },
    [
      wallet,
      defaultScope,
      defaultTtlMs,
      defaultSignerWeight,
      customAuthorize,
      config.horizonUrl,
      config.networkPassphrase,
      horizonHeaders,
      network,
      persistence,
      persistenceMode,
      reportError,
    ],
  );

  const clearLocalSession = useCallback(async (): Promise<void> => {
    recordRef.current = null;
    setSession(null);
    await removeSessionKeyRecord(persistence);
  }, [persistence]);

  const revokeSession = useCallback(
    async (opts?: { skipOnChain?: boolean; fee?: string }): Promise<void> => {
      const current = recordRef.current;
      if (!current) {
        await clearLocalSession();
        return;
      }

      setError(null);
      setIsRevoking(true);
      try {
        if (!opts?.skipOnChain) {
          if (customRevoke) {
            await customRevoke({
              sessionPublicKey: current.publicKey,
              ownerPublicKey: current.ownerPublicKey,
              networkPassphrase: current.networkPassphrase,
            });
          } else {
            const ownerPublicKey = wallet.publicKey ?? current.ownerPublicKey;
            const server = createHorizonServer({
              horizonUrl: config.horizonUrl,
              headers: horizonHeaders,
            });
            const account = await server.loadAccount(ownerPublicKey);
            const tx = new TransactionBuilder(account, {
              fee: opts?.fee ?? BASE_FEE,
              networkPassphrase: current.networkPassphrase,
            })
              .addOperation(
                Operation.setOptions({
                  signer: {
                    ed25519PublicKey: current.publicKey,
                    weight: 0,
                  },
                }),
              )
              .setTimeout(180)
              .build();

            const signedXdr = await wallet.signTransaction(tx.toXDR(), {
              networkPassphrase: current.networkPassphrase,
              address: ownerPublicKey,
            });
            const signedTx = TransactionBuilder.fromXDR(
              signedXdr,
              current.networkPassphrase,
            );
            await server.submitTransaction(signedTx);
          }
        }

        const revokedInfo: SessionKeyInfo = {
          ...toSessionKeyInfo(current),
          revoked: true,
        };
        recordRef.current = null;
        setSession(null);
        setIsExpired(false);
        await removeSessionKeyRecord(persistence);
        onRevoked?.(revokedInfo);
      } catch (err) {
        throw reportError(err, "Failed to revoke session key");
      } finally {
        setIsRevoking(false);
      }
    },
    [
      clearLocalSession,
      customRevoke,
      wallet,
      config.horizonUrl,
      horizonHeaders,
      persistence,
      onRevoked,
      reportError,
    ],
  );

  const canSignTransaction = useCallback(
    (
      txXdr: string,
      opts?: { networkPassphrase?: string },
    ): SessionKeyScopeCheckResult => {
      const current = recordRef.current;
      if (!current) {
        return {
          allowed: false,
          code: "REVOKED",
          reason: "No active session key.",
        };
      }
      return checkSessionKeyScope(
        toSessionKeyInfo(current),
        txXdr,
        opts?.networkPassphrase ?? current.networkPassphrase,
      );
    },
    [],
  );

  const canInvoke = useCallback(
    (params: SessionKeyInvocationCheck): SessionKeyScopeCheckResult => {
      const current = recordRef.current;
      if (!current) {
        return {
          allowed: false,
          code: "REVOKED",
          reason: "No active session key.",
        };
      }
      return checkInvocationScope(toSessionKeyInfo(current), params);
    },
    [],
  );

  const signTransaction = useCallback(
    async (
      txXdr: string,
      opts?: { networkPassphrase?: string },
    ): Promise<string> => {
      setError(null);
      setIsSigning(true);
      try {
        const current = recordRef.current;
        if (!current) {
          throw new SessionKeyScopeError(
            "REVOKED",
            "No active session key. Call createSession() first.",
          );
        }

        const passphrase = opts?.networkPassphrase ?? current.networkPassphrase;
        const check = checkSessionKeyScope(
          toSessionKeyInfo(current),
          txXdr,
          passphrase,
        );

        if (!check.allowed) {
          if (check.code === "EXPIRED") {
            const expiredInfo = toSessionKeyInfo(current);
            recordRef.current = null;
            setSession(null);
            setIsExpired(true);
            await removeSessionKeyRecord(persistence);
            onExpired?.(expiredInfo);
          }
          throw new SessionKeyScopeError(check.code, check.reason);
        }

        const keypair = Keypair.fromSecret(current.secretKey);
        const tx = TransactionBuilder.fromXDR(txXdr, passphrase);
        tx.sign(keypair);
        const signedXdr = tx.toXDR();

        const updatedRecord: SessionKeyRecord = {
          ...current,
          usage: applySessionKeyUsage(current.usage, check.spendByAsset),
        };
        recordRef.current = updatedRecord;
        await saveSessionKeyRecord(updatedRecord, persistence);
        setSession(toSessionKeyInfo(updatedRecord));

        return signedXdr;
      } catch (err) {
        throw reportError(err, "Failed to sign transaction with session key");
      } finally {
        setIsSigning(false);
      }
    },
    [persistence, onExpired, reportError],
  );

  const isActive = useMemo(
    () => Boolean(session && !session.revoked && Date.now() < session.expiresAt),
    [session],
  );

  const remainingMs = useMemo(() => {
    if (!session || session.revoked) return 0;
    return Math.max(0, session.expiresAt - Date.now());
  }, [session]);

  return {
    session,
    isActive,
    isExpired,
    remainingMs,
    isCreating,
    isRevoking,
    isSigning,
    error,
    createSession,
    revokeSession,
    signTransaction,
    canSignTransaction,
    canInvoke,
    clearLocalSession,
  };
}
