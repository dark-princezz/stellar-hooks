/**
 * @file usePayment.ts
 * @description Hook for building and submitting Stellar payments.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback } from "react";
import { Asset, Memo, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { useTransactionCore } from "./useTransactionCore";
import type { WalletId } from "../wallets/types";
import { useWallet } from "./useWallet";
import { useFreighter } from "./useFreighter";
import type { TransactionStatus, StellarPublicKey, StellarAssetIssuer, StellarTransactionError } from "../types";
import { unsafeAsXdrString } from "../types";
import { validatePublicKey } from "../utils";
import { createHorizonServer } from "../utils/serverFactory";

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Describes the asset to send.
 * Use `{ type: "native" }` for XLM.
 * Use `{ type: "credit", code: "USDC", issuer: "G..." }` for any other asset.
 */
export type PaymentAsset =
  | { type: "native" }
  | { type: "credit"; code: string; issuer: StellarAssetIssuer };

export interface UsePaymentOptions {
  /** Recipient Stellar address (G...) */
  destination: StellarPublicKey;
  /** Asset to send */
  asset: PaymentAsset;
  /** Amount as a string, e.g. "10.5" */
  amount: string;
  /** Optional memo text (max 28 bytes) */
  memo?: string | undefined;
  /** Fee in stroops. Default: 100 */
  fee?: number | undefined;
  /** Polling timeout in seconds. Default: 60 */
  timeoutSeconds?: number | undefined;
  /** Optional wallet ID to sign with (e.g. "albedo", "freighter", "xbull"). Default: active wallet or freighter */
  walletId?: WalletId | undefined;
  /** Additional transaction middleware to execute for this hook instance */
  middleware?: import("../middleware").TransactionMiddleware[] | undefined;
  /** Callback fired before transaction submission. Return false to abort submission. */
  onBeforeSubmit?: import("../types").OnBeforeSubmitCallback | undefined;
  /** Callback fired after transaction submission finishes or fails. */
  onAfterSubmit?: import("../types").OnAfterSubmitCallback | undefined;
  /** Callback fired when the transaction is successfully confirmed. */
  onSuccess?: ((hash: string) => void) | undefined;
  /** Callback fired when the transaction fails or an error occurs. */
  onError?: ((error: StellarTransactionError) => void) | undefined;
}

/**
 * @example
 * ```tsx
 * const {
 *   submit,    // () => Promise<void> — build, sign, and submit the payment
 *   status,    // "idle" | "submitting" | "polling" | "success" | "error"
 *   hash,      // string | null — transaction hash on success
 *   isLoading, // boolean
 *   isSuccess, // boolean
 *   isError,   // boolean
 *   error,     // Error | null
 *   reset,     // () => void
 * } = usePayment({
 *   destination: "GBXXX...",
 *   asset: { type: "native" },
 *   amount: "10",
 *   memo: "Thanks!",
 * });
 *
 * return <button onClick={submit} disabled={isLoading}>Send XLM</button>;
 * ```
 */
export interface UsePaymentReturn {
  /** Call this to build, sign, and submit the payment */
  submit: () => Promise<void>;
  status: TransactionStatus;
  hash: string | null;
  error: StellarTransactionError | null;
  isLoading: boolean;
  isSuccess: boolean;
  isError: boolean;
  reset: () => void;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Builds a classic Stellar payment operation, signs it via connected wallet (Freighter, Albedo, etc.),
 * and submits it through Horizon with polling for confirmation.
 *
 * This hook simplifies the payment workflow by handling transaction building, signing,
 * submission, and confirmation polling in a single interface. It supports both native
 * XLM payments and custom asset payments.
 *
 * Wraps `useTransaction({ mode: "classic" })` for submission and polling.
 *
 * @param options - Payment configuration
 * @param options.destination - Recipient Stellar address (G...)
 * @param options.asset - Asset to send (native or credit asset)
 * @param options.amount - Amount as a string, e.g. "10.5"
 * @param options.memo - Optional memo text (max 28 bytes)
 * @param options.fee - Fee in stroops (default: 100)
 * @param options.timeoutSeconds - Polling timeout in seconds (default: 60)
 * @param options.walletId - Optional wallet ID to sign with (default: active wallet or freighter)
 * @param options.onSuccess - Callback fired when transaction is successfully confirmed
 * @param options.onError - Callback fired when transaction fails or error occurs
 *
 * @returns Object containing payment execution state and methods
 * @returns {function} returns.submit - Call this to build, sign, and submit the payment
 * @returns {string} returns.status - Transaction status: "idle" | "submitting" | "polling" | "success" | "error"
 * @returns {string|null} returns.hash - Transaction hash on success
 * @returns {Error|null} returns.error - Transaction error if failed
 * @returns {boolean} returns.isLoading - True during submission or polling
 * @returns {boolean} returns.isSuccess - True when payment completed successfully
 * @returns {boolean} returns.isError - True when payment failed
 * @returns {function} returns.reset - Reset the hook to idle state
 *
 * @example
 * ```tsx
 * const { submit, status, hash, error } = usePayment({
 *   destination: "GBXXX...",
 *   asset: { type: "native" },
 *   amount: "10",
 *   memo: "Thanks!",
 *   walletId: "albedo",
 * });
 *
 * return <button onClick={submit}>Send XLM</button>;
 * ```
 */
export function usePayment(options: UsePaymentOptions): UsePaymentReturn {
  const {
    destination,
    asset,
    amount,
    memo,
    fee = 100,
    timeoutSeconds = 60,
    walletId,
    middleware,
    onBeforeSubmit,
    onAfterSubmit,
    onSuccess,
    onError,
  } = options;

  const { config } = useStellarContext();
  const freighter = useFreighter();
  const wallet = useWallet(walletId ? { walletId } : undefined);

  const publicKey = wallet.publicKey ?? freighter.publicKey;

  const { submit: submitXdr, reset, ...txState } = useTransactionCore({
    mode: "classic",
    timeoutSeconds,
    debugLabel: "usePayment",
    middleware,
    onBeforeSubmit,
    onAfterSubmit,
    ...(onSuccess && { onSuccess }),
    ...(onError && { onError }),
  });

  const submit = useCallback(async () => {
    if (!publicKey) {
      throw new Error("Wallet is not connected. Call connect() first.");
    }

    validatePublicKey(destination, "destination");
    if (asset.type === "credit") {
      validatePublicKey(asset.issuer, "asset.issuer");
    }

    // 1. Load the source account from Horizon to get the sequence number
    const server = createHorizonServer(config);
    const sourceAccount = await server.loadAccount(publicKey);

    // 2. Resolve the asset
    const stellarAsset =
      asset.type === "native"
        ? Asset.native()
        : new Asset(asset.code, asset.issuer);

    // 3. Build the transaction
    const builder = new TransactionBuilder(sourceAccount, {
      fee: String(fee),
      networkPassphrase: config.networkPassphrase,
    })
      .addOperation(
        Operation.payment({
          destination,
          asset: stellarAsset,
          amount,
        })
      )
      .setTimeout(timeoutSeconds);

    // 4. Attach memo if provided
    if (memo) {
      builder.addMemo(Memo.text(memo));
    }

    const builtTx = builder.build();
    const builtXdr = builtTx.toXDR();

    // 5. Sign via active wallet (Albedo / Freighter / xBull / etc)
    let signedXdr: string;
    if (wallet.isConnected) {
      signedXdr = await wallet.signTransaction(builtXdr, {
        networkPassphrase: config.networkPassphrase,
      });
    } else {
      signedXdr = await freighter.signTransaction(unsafeAsXdrString(builtXdr), {
        networkPassphrase: config.networkPassphrase,
      });
    }

    await submitXdr(unsafeAsXdrString(signedXdr));
  }, [destination, asset, amount, memo, fee, timeoutSeconds, config, publicKey, wallet, freighter, submitXdr]);

  return {
    ...txState,
    status: txState.status,
    hash: txState.hash,
    error: txState.error,
    isLoading: txState.isLoading,
    isSuccess: txState.isSuccess,
    isError: txState.isError,
    submit,
    reset,
  };
}
