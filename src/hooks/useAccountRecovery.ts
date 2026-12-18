/**
 * @file useAccountRecovery.ts
 * @description Hook for SEP-30 recovery signer registration with a recovery server.
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0030.md
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useState } from "react";

// ─── Types ───────────────────────────────────────────────────────────────────

/** An authentication method an identity can use to authenticate with the recovery server. */
export interface Sep30AuthMethod {
  /** Authentication type, e.g. `"stellar_address"`, `"phone_number"`, `"email"`. */
  type: string;
  /** Value for this auth method (e.g. a G-address, phone number, or email). */
  value: string;
}

/** An identity (role) registered with the recovery server. */
export interface Sep30Identity {
  /** Role of this identity, e.g. `"owner"`, `"sender"`, `"receiver"`. */
  role: string;
  /** Authentication methods this identity can use to authenticate. */
  authMethods: Sep30AuthMethod[];
}

/** Parameters for registering an account with a SEP-30 recovery server. */
export interface AccountRecoveryRegistrationParams {
  /** The Stellar account address (G...) to register with the recovery server. */
  account: string;
  /** SEP-10 JWT or other auth token to authenticate with the recovery server. */
  authToken: string;
  /** Identities to register (at least one required by most servers). */
  identities: Sep30Identity[];
}

/** A signer returned by the SEP-30 registration response. */
export interface Sep30RecoverySigner {
  /** The signer's G... public key. */
  key: string;
}

/** Full SEP-30 account registration response from the recovery server. */
export interface AccountRecoveryResult {
  /** The registered account address. */
  address: string;
  /** The recovery signer(s) assigned by the server. Add these to the Stellar account. */
  signers: Sep30RecoverySigner[];
  /** Registered identities as returned by the server. */
  identities: Array<{
    role: string;
    authenticated?: boolean;
    [key: string]: unknown;
  }>;
  /** Raw response body for access to any non-standard fields. */
  raw: Record<string, unknown>;
}

export interface UseAccountRecoveryOptions {
  /**
   * Base URL of the SEP-30 recovery server
   * (e.g. `"https://recovery.stellar.org"`).
   */
  recoveryServerUrl: string | null | undefined;
}

export interface UseAccountRecoveryReturn {
  /**
   * Register the account with the SEP-30 recovery server.
   * Resolves with the server's response, including the recovery signer key
   * that the caller should add to the Stellar account.
   */
  register: (params: AccountRecoveryRegistrationParams) => Promise<AccountRecoveryResult>;
  /** Result from the last successful `register` call, or `null`. */
  data: AccountRecoveryResult | null;
  /** True while the registration request is in flight. */
  isLoading: boolean;
  /** Alias for `isLoading` (matches React Query / TanStack Query naming). */
  isPending: boolean;
  /** Last error, if any. */
  error: Error | null;
  /** Clear `data` and `error`. */
  reset: () => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Convert `Sep30Identity[]` (camelCase) to the snake_case body SEP-30 expects. */
export function buildSep30RequestBody(
  identities: Sep30Identity[]
): Record<string, unknown> {
  return {
    identities: identities.map((id) => ({
      role: id.role,
      auth_methods: id.authMethods.map((m) => ({ type: m.type, value: m.value })),
    })),
  };
}

/** Parse a raw SEP-30 registration response body. */
export function parseSep30RegistrationResponse(
  raw: Record<string, unknown>
): AccountRecoveryResult {
  if (typeof raw.address !== "string") {
    throw new Error(
      "SEP-30 recovery server returned a response without an `address` field"
    );
  }

  const rawSigners = Array.isArray(raw.signers) ? raw.signers : [];
  const signers: Sep30RecoverySigner[] = rawSigners
    .filter((s): s is { key: string } => typeof s?.key === "string")
    .map((s) => ({ key: s.key }));

  const rawIdentities = Array.isArray(raw.identities) ? raw.identities : [];

  return {
    address: raw.address,
    signers,
    identities: rawIdentities as AccountRecoveryResult["identities"],
    raw,
  };
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Registers a Stellar account with a SEP-30 recovery server and exposes the
 * recovery signer key returned by the server.  After `register` resolves, add
 * `data.signers[0].key` (or all keys) to the Stellar account as an additional
 * signer so the recovery server can help recover the account later.
 *
 * @example
 * ```tsx
 * const { register, data, isLoading, error } = useAccountRecovery({
 *   recoveryServerUrl: "https://recovery.stellar.org",
 * });
 *
 * const result = await register({
 *   account: publicKey,
 *   authToken: jwt,
 *   identities: [
 *     {
 *       role: "owner",
 *       authMethods: [{ type: "stellar_address", value: publicKey }],
 *     },
 *   ],
 * });
 * // Add result.signers[0].key to the Stellar account as a co-signer.
 * ```
 */
export function useAccountRecovery({
  recoveryServerUrl,
}: UseAccountRecoveryOptions): UseAccountRecoveryReturn {
  const [data, setData] = useState<AccountRecoveryResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const register = useCallback(
    async (params: AccountRecoveryRegistrationParams): Promise<AccountRecoveryResult> => {
      setIsLoading(true);
      setError(null);

      try {
        if (!recoveryServerUrl) throw new Error("recoveryServerUrl is required");
        if (!params.account) throw new Error("account is required");
        if (!params.authToken) throw new Error("authToken is required");
        if (!params.identities || params.identities.length === 0) {
          throw new Error("At least one identity is required for SEP-30 registration");
        }

        const base = recoveryServerUrl.replace(/\/+$/, "");
        const url = `${base}/accounts/${encodeURIComponent(params.account)}`;
        const body = buildSep30RequestBody(params.identities);

        let res: Response;
        try {
          res = await fetch(url, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${params.authToken}`,
            },
            body: JSON.stringify(body),
          });
        } catch (networkErr) {
          throw new Error(
            networkErr instanceof Error
              ? networkErr.message
              : "Network request to recovery server failed"
          );
        }

        const text = await res.text();
        let responseBody: Record<string, unknown> = {};
        try {
          responseBody = JSON.parse(text) as Record<string, unknown>;
        } catch {
          responseBody = {};
        }

        if (!res.ok) {
          const message =
            typeof responseBody.error === "string"
              ? responseBody.error
              : typeof responseBody.message === "string"
                ? responseBody.message
                : `SEP-30 recovery server responded with ${res.status}: ${res.statusText}`;
          throw new Error(message);
        }

        const result = parseSep30RegistrationResponse(responseBody);
        setData(result);
        return result;
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        setError(e);
        throw e;
      } finally {
        setIsLoading(false);
      }
    },
    [recoveryServerUrl]
  );

  const reset = useCallback(() => {
    setData(null);
    setError(null);
  }, []);

  return { register, data, isLoading, isPending: isLoading, error, reset };
}
