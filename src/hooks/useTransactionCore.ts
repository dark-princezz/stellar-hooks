/**
 * @file useTransactionCore.ts
 * @description Internal hook for submitting and polling pre-signed Stellar/Soroban transactions.
 *              Used by specific operation hooks (usePayment, useBumpSequence, etc.).
 *              Not exported from the public API — use useTransaction for the full lifecycle.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useReducer } from "react";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import * as rpc from "@stellar/stellar-sdk/rpc";
import { useStellarContext } from "../context";
import { useHookActivityDebug } from "../devtools/useHookActivityDebug";
import type {
  TransactionState,
  TransactionStatus,
  StellarXdrString,
  StellarTxHash,
  StellarTransactionError,
  OnBeforeSubmitCallback,
  OnAfterSubmitCallback,
} from "../types";
import { asTxHash } from "../types";
import { sleep, backoff } from "../utils";
import { createHookLogger } from "../utils/logger";
import { markTransactionStageStart, markTransactionStageEnd } from "../utils/performance";
import { SPAN_NAMES, endSpanError, endSpanOk, startSpan, type TracingSpan } from "../utils/tracing";
import {
  type TransactionMiddleware,
  type TransactionMiddlewareContext,
  TransactionPipeline,
  getRegisteredTransactionMiddleware,
} from "../middleware";
import { createRpcServer, createHorizonServer } from "../utils/serverFactory";

// ─── Options ──────────────────────────────────────────────────────────────────

export interface RetryStrategy {
  /** Maximum number of consecutive network failures allowed before giving up. Default: 3 */
  maxRetries?: number;
  /** Multiplier for exponential backoff on retries. Default: 1.5 */
  backoffMultiplier?: number;
}

export interface UseTransactionCoreOptions {
  /** "soroban" uses rpc; "classic" uses Horizon. Default: "soroban" */
  mode?: "soroban" | "classic" | undefined;
  /** Polling timeout in seconds. Default: 60 */
  timeoutSeconds?: number | undefined;
  /** Configuration for handling network failures during polling */
  retryStrategy?: RetryStrategy | undefined;
  /** Friendly label shown in the development hook overlay. */
  debugLabel?: string | undefined;
  /** Additional middleware to run before transaction submission */
  middleware?: TransactionMiddleware[] | undefined;
  /** Callback fired before transaction submission. Return false to abort submission. */
  onBeforeSubmit?: OnBeforeSubmitCallback | undefined;
  /** Callback fired after transaction submission finishes or fails. */
  onAfterSubmit?: OnAfterSubmitCallback | undefined;
  /** Callback fired when the transaction is successfully confirmed. */
  onSuccess?: ((hash: string) => void) | undefined;
  /** Callback fired when the transaction fails or an error occurs. */
  onError?: ((error: StellarTransactionError) => void) | undefined;
}

export interface UseTransactionCoreReturn extends TransactionState {
  submit: (signedXdr: StellarXdrString) => Promise<void>;
  reset: () => void;
}

// ─── Reducer ──────────────────────────────────────────────────────────────────

type Action =
  | { type: "RESET" }
  | { type: "STATUS"; payload: TransactionStatus }
  | { type: "SUCCESS"; hash: StellarTxHash }
  | { type: "ERROR"; payload: StellarTransactionError };

function reducer(state: TransactionState, action: Action): TransactionState {
  switch (action.type) {
    case "RESET":
      return { status: "idle", hash: null, result: null, error: null, isLoading: false, isSuccess: false, isError: false };
    case "STATUS":
      return { ...state, status: action.payload, isLoading: true, isSuccess: false, isError: false };
    case "SUCCESS":
      return { status: "success", hash: action.hash, result: null, error: null, isLoading: false, isSuccess: true, isError: false };
    case "ERROR":
      return { ...state, status: "error", error: action.payload, isLoading: false, isSuccess: false, isError: true };
    default:
      return state;
  }
}

const initial: TransactionState = {
  status: "idle",
  hash: null,
  result: null,
  error: null,
  isLoading: false,
  isSuccess: false,
  isError: false,
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Core submission and polling engine for Stellar/Soroban transactions.
 *
 * @param options - Configuration options for mode ("soroban" | "classic"), retries, and callbacks
 *
 * @example
 * ```tsx
 * const { submit, status, isLoading, isSuccess, error } = useTransactionCore({
 *   mode: "soroban",
 *   timeoutSeconds: 30,
 * });
 *
 * const handleSubmit = async (signedXdr: string) => {
 *   await submit(signedXdr);
 * };
 * ```
 *
 * @see [Transaction Building Guide](/guide/transactions)
 */
export function useTransactionCore(
  options: UseTransactionCoreOptions = {},
): UseTransactionCoreReturn {
  const {
    mode = "soroban",
    timeoutSeconds = 60,
    retryStrategy = {},
    debugLabel = "useTransactionCore",
    middleware = [],
    onBeforeSubmit,
    onAfterSubmit,
    onSuccess,
    onError,
  } = options;
  const { maxRetries = 3, backoffMultiplier = 1.5 } = retryStrategy;
  const stellarContext = useStellarContext();
  const { config } = stellarContext;
  const [state, dispatch] = useReducer(reducer, initial);

  useHookActivityDebug({
    name: debugLabel,
    status: state.status,
    error: state.error,
  });

  const submit = useCallback(
    async (signedXdr: StellarXdrString) => {
      const log = createHookLogger(debugLabel, "useTransactionCore");

      if (onBeforeSubmit) {
        const shouldProceed = await onBeforeSubmit({ signedXdr, mode });
        if (shouldProceed === false) {
          log.stateTransition(state.status, "idle");
          dispatch({ type: "RESET" });
          return;
        }
      }

      log.stateTransition(state.status, "submitting");
      dispatch({ type: "STATUS", payload: "submitting" });
      const submitStartMark = markTransactionStageStart("submit");
      let submitSpan: TracingSpan | null = startSpan(SPAN_NAMES.txSubmit, {
        "stellar_hooks.mode": mode,
      });
      let submitEnded = false;
      let confirmStartMark: string | null = null;
      let confirmEnded = false;
      let confirmSpan: TracingSpan | null = null;

      const endSubmit = (error?: unknown) => {
        if (!submitEnded) {
          markTransactionStageEnd("submit", submitStartMark);
          if (submitSpan) {
            if (error !== undefined) endSpanError(submitSpan, error);
            else endSpanOk(submitSpan);
            submitSpan = null;
          }
          submitEnded = true;
        }
      };
      const startConfirm = () => {
        if (confirmStartMark === null && !confirmEnded) {
          confirmStartMark = markTransactionStageStart("confirm");
          confirmSpan = startSpan(SPAN_NAMES.txConfirm, { "stellar_hooks.mode": mode });
        }
      };
      const endConfirm = (error?: unknown) => {
        if (!confirmEnded) {
          markTransactionStageEnd("confirm", confirmStartMark);
          if (confirmSpan) {
            if (error !== undefined) endSpanError(confirmSpan, error);
            else endSpanOk(confirmSpan);
            confirmSpan = null;
          }
          confirmEnded = true;
        }
      };

      const pipeline = new TransactionPipeline([
        ...getRegisteredTransactionMiddleware(),
        ...(stellarContext.middleware ?? []),
        ...middleware,
      ]);

      const middlewareContext: TransactionMiddlewareContext = {
        signedXdr,
        networkPassphrase: config.networkPassphrase,
        mode,
        meta: {},
      };

      try {
        await pipeline.execute(middlewareContext, async () => {
          if (mode === "soroban") {
            const server = createRpcServer(config);
            const tx = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase);

            log.rpc("sorobanRpc.sendTransaction", { sorobanRpcUrl: config.sorobanRpcUrl });
            const sendResult = await server.sendTransaction(tx);

            if (sendResult.status === "ERROR") {
              const error: StellarTransactionError = {
                type: "network",
                message: `Submission failed: ${JSON.stringify(sendResult.errorResult)}`,
              };
              endSubmit(error);
              log.error("Submission failed", { error });
              dispatch({ type: "ERROR", payload: error });
              await onAfterSubmit?.({ signedXdr, mode, error, isSuccess: false });
              onError?.(error);
              return;
            }

            endSubmit();
            const txHash = sendResult.hash;
            log.stateTransition("submitting", "polling", { txHash });
            dispatch({ type: "STATUS", payload: "polling" });
            startConfirm();

            const deadline = Date.now() + timeoutSeconds * 1000;
            let attempt = 0;
            let consecutiveFailures = 0;

            while (Date.now() < deadline) {
              await sleep(backoff(attempt));
              attempt++;

              let getResult;
              try {
                log.rpc("sorobanRpc.getTransaction", { txHash, attempt });
                getResult = await server.getTransaction(txHash);
                consecutiveFailures = 0; // Reset failures on successful network request
              } catch (pollingErr) {
                consecutiveFailures++;
                const isNetworkError =
                  pollingErr instanceof Error &&
                  (pollingErr.message.includes("NetworkError") ||
                    pollingErr.message.includes("ECONNREFUSED") ||
                    pollingErr.message.includes("timeout") ||
                    pollingErr.message.includes("fetch"));

                if (isNetworkError && consecutiveFailures <= maxRetries) {
                  log.warnByDefault(
                    `Polling network error. Retry ${consecutiveFailures}/${maxRetries}...`,
                    { attempt: consecutiveFailures, maxRetries, txHash, error: pollingErr },
                  );
                  const retryDelay = 1000 * Math.pow(backoffMultiplier, consecutiveFailures);
                  await sleep(retryDelay);
                  continue; // Skip the rest of this loop tick and try polling again
                } else {
                  throw pollingErr; // Exceeded retries or non-network error, bubble up to outer catch
                }
              }

              if (getResult.status === rpc.Api.GetTransactionStatus.SUCCESS) {
                endConfirm();
                log.stateTransition("polling", "success", { hash: txHash });
                dispatch({ type: "SUCCESS", hash: asTxHash(txHash) });
                await onAfterSubmit?.({ signedXdr, mode, hash: txHash, isSuccess: true });
                onSuccess?.(txHash);
                return;
              }

              if (getResult.status === rpc.Api.GetTransactionStatus.FAILED) {
                const error: StellarTransactionError = {
                  type: "transaction",
                  resultCode: "unknown",
                  message: `Transaction failed on-chain`,
                };
                endConfirm(error);
                log.error("Transaction failed on-chain", { txHash, error });
                dispatch({ type: "ERROR", payload: error });
                await onAfterSubmit?.({ signedXdr, mode, error, isSuccess: false });
                onError?.(error);
                return;
              }
            }

            const timeoutError: StellarTransactionError = {
              type: "timeout",
              message: `Transaction polling timed out after ${timeoutSeconds}s: ${txHash}`,
            };
            endConfirm(timeoutError);
            log.error("Transaction polling timed out", { txHash, error: timeoutError });
            dispatch({ type: "ERROR", payload: timeoutError });
            await onAfterSubmit?.({ signedXdr, mode, error: timeoutError, isSuccess: false });
            onError?.(timeoutError);
          } else {
            const server = createHorizonServer(config);
            const tx = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase);

            const result = await server.submitTransaction(tx as Parameters<typeof server.submitTransaction>[0]);
            endSubmit();
            log.stateTransition("submitting", "success", { hash: result.hash });
            dispatch({ type: "SUCCESS", hash: asTxHash(result.hash) });
            await onAfterSubmit?.({ signedXdr, mode, hash: result.hash, isSuccess: true });
            onSuccess?.(result.hash);
          }
        });
      } catch (err) {
        if (!submitEnded) {
          endSubmit(err);
        } else if (confirmStartMark !== null) {
          endConfirm(err);
        }
        let error: StellarTransactionError;
        const message = err instanceof Error ? err.message : String(err);

        if (
          message.includes("NetworkError") ||
          message.includes("ECONNREFUSED") ||
          message.includes("ENOTFOUND") ||
          message.includes("timeout") ||
          message.includes("network")
        ) {
          error = {
            type: "network",
            message: `Network error during transaction: ${message}`,
          };
        } else {
          error = {
            type: "network",
            message: `Unexpected error: ${message}`,
          };
        }

        log.error("Submission failed", { error: err });
        dispatch({ type: "ERROR", payload: error });
        await onAfterSubmit?.({ signedXdr, mode, error, isSuccess: false });
        onError?.(error);
      }
    },
    [
      debugLabel,
      mode,
      config,
      timeoutSeconds,
      maxRetries,
      backoffMultiplier,
      middleware,
      stellarContext.middleware,
      onBeforeSubmit,
      onAfterSubmit,
      onSuccess,
      onError,
      state.status,
    ],
  );

  const reset = useCallback(() => dispatch({ type: "RESET" }), []);

  return { ...state, submit, reset };
}
