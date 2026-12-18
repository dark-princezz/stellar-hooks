/**
 * @file useSignMessage.ts
 * @description Hook for signing an arbitrary message with the connected wallet.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useState } from "react";
import { useWallet } from "./useWallet";
import type { StellarPublicKey } from "../types";
import type { WalletId } from "../wallets/types";
import {
  ErrorCode,
  StellarHookError,
  WalletNotConnectedError,
  isUserRejectionMessage,
} from "../utils/errors";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface UseSignMessageOptions {
  /** Pre-select a wallet to sign with (e.g. `"freighter"`, `"albedo"`). */
  walletId?: WalletId;
  /** Silently restore the last-used wallet on mount. Default: `false`. */
  autoConnect?: boolean;
}

export interface SignMessageOptions {
  /** Account to sign with when the wallet has more than one connected. */
  accountToSign?: string;
}

export interface UseSignMessageReturn {
  /**
   * Ask the active wallet to sign a message. Resolves with the signature
   * (base64 for Freighter/Albedo) or rejects with a `StellarHookError`.
   */
  signMessage: (message: string, opts?: SignMessageOptions) => Promise<string>;
  /** Most recent signature, or `null` before the first successful call. */
  signature: string | null;
  /** `true` while a signature request is in flight. */
  isSigning: boolean;
  /**
   * Whether the active wallet implements message signing. Check this before
   * rendering a sign button for wallets that do not support it.
   */
  isSupported: boolean;
  /** Most recent signing error, or `null`. */
  error: Error | null;
  /** Active wallet public key, or `null` when not connected. */
  publicKey: StellarPublicKey | null;
  /** Whether a wallet is currently connected. */
  isConnected: boolean;
  /** The currently active wallet, or `null`. */
  activeWallet: WalletId | null;
  /** Available installed wallets. */
  availableWallets: WalletId[];
  /** Prompt to select/connect a wallet. Resolves with its public key. */
  connect: (walletId?: WalletId) => Promise<StellarPublicKey | null>;
  /** Switch the active wallet without re-prompting. */
  setActiveWallet: (id: WalletId) => void;
  /** Clear the signature and error. */
  reset: () => void;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Sign an arbitrary message with the connected wallet.
 *
 * Wallets opt in to message signing through their adapter metadata, so
 * `isSupported` lets a UI hide the action for wallets that cannot sign
 * messages. A wallet that rejects the request rejects the returned promise
 * with a `StellarHookError` whose `code` is `USER_REJECTED`.
 *
 * @example
 * ```tsx
 * const { signMessage, signature, isSigning, isSupported, connect, isConnected } =
 *   useSignMessage({ walletId: "freighter" });
 *
 * if (!isConnected) return <button onClick={() => void connect()}>Connect</button>;
 * if (!isSupported) return <p>This wallet cannot sign messages.</p>;
 *
 * const signature = await signMessage("Sign in to example.com");
 * ```
 */
export function useSignMessage(
  options: UseSignMessageOptions = {},
): UseSignMessageReturn {
  const { walletId, autoConnect = false } = options;

  const wallet = useWallet({
    autoConnect,
    ...(walletId !== undefined && { walletId }),
  });
  const [signature, setSignature] = useState<string | null>(null);
  const [localError, setLocalError] = useState<Error | null>(null);

  const isSupported = wallet.activeWalletInfo?.meta.supportsSignMessage ?? false;

  const signMessage = useCallback(
    async (message: string, opts?: SignMessageOptions): Promise<string> => {
      if (!wallet.isConnected) {
        throw new WalletNotConnectedError(
          "No wallet is connected. Call connect() before signMessage().",
        );
      }
      if (!isSupported) {
        throw new StellarHookError(
          `"${wallet.activeWallet}" does not support message signing. Check isSupported before calling signMessage().`,
          {
            code: ErrorCode.UNSUPPORTED_OPERATION,
            context: { walletId: wallet.activeWallet },
          },
        );
      }
      if (typeof message !== "string" || message.length === 0) {
        throw new StellarHookError("A non-empty message is required.", {
          code: ErrorCode.VALIDATION_ERROR,
        });
      }

      setLocalError(null);
      try {
        const signed = await wallet.signMessage(message, opts);
        setSignature(signed);
        return signed;
      } catch (err) {
        const fallbackCode =
          err instanceof Error && isUserRejectionMessage(err.message)
            ? ErrorCode.USER_REJECTED
            : ErrorCode.WALLET_SIGN_FAILED;
        const wrapped = StellarHookError.from(
          err,
          "Failed to sign message",
          { walletId: wallet.activeWallet },
          fallbackCode,
        );
        setLocalError(wrapped);
        throw wrapped;
      }
    },
    [
      wallet.isConnected,
      wallet.activeWallet,
      wallet.signMessage,
      isSupported,
    ],
  );

  const reset = useCallback(() => {
    setSignature(null);
    setLocalError(null);
    wallet.clearError();
  }, [wallet.clearError]);

  return {
    signMessage,
    signature,
    isSigning: wallet.isSigningMessage,
    isSupported,
    error: localError ?? wallet.error,
    publicKey: wallet.publicKey,
    isConnected: wallet.isConnected,
    activeWallet: wallet.activeWallet,
    availableWallets: wallet.availableWallets,
    connect: wallet.connect,
    setActiveWallet: wallet.setActiveWallet,
    reset,
  };
}
