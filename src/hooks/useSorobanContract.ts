/**
 * @file useSorobanContract.ts
 * @description Hook for interacting with Soroban smart contracts.
 * @package stellar-hooks
 * @license MIT
 */

import { createHookLogger } from "../utils/logger";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  Contract,
  TransactionBuilder,
  BASE_FEE,
  xdr,
  nativeToScVal,
} from "@stellar/stellar-sdk/minimal";
import type { Transaction } from "@stellar/stellar-sdk/minimal";
import * as rpc from "@stellar/stellar-sdk/rpc";
import { useStellarContext } from "../context";
import { useFreighter } from "./useFreighter";
import { useHookActivityDebug } from "../devtools/useHookActivityDebug";
import type {
  ContractCallOptions,
  SorobanSimulationEstimate,
  UseContractCallReturn,
  TransactionStatus,
  StellarContractId,
  StellarTxHash,
  StellarTransactionError,
} from "../types";
import { unsafeAsXdrString, asTxHash, unsafeAsTxHash } from "../types";
import { sleep, backoff, validateContractId, warnDeprecated } from "../utils";
import { createRpcServer } from "../utils/serverFactory";

// ─── State ─────────────────────────────────────────────────────────────────────

interface ContractState<TResult> {
  status: TransactionStatus;
  hash: StellarTxHash | null;
  result: TResult | null;
  error: StellarTransactionError | null;
  simulation: rpc.Api.SimulateTransactionResponse | null;
  estimatedCost: SorobanSimulationEstimate | null;
}

type Action<TResult> =
  | { type: "RESET" }
  | { type: "BUILDING"; optimisticResult?: TResult }
  | {
      type: "SIMULATION";
      payload: {
        simulation: rpc.Api.SimulateTransactionResponse;
        estimatedCost: SorobanSimulationEstimate;
      };
    }
  | {
      type: "SIGNING";
      payload: {
        simulation: rpc.Api.SimulateTransactionResponse;
        estimatedCost: SorobanSimulationEstimate;
      };
    }
  | { type: "SUBMITTING" }
  | { type: "POLLING" }
  | { type: "SUCCESS"; payload: TResult; hash: StellarTxHash }
  | { type: "ERROR"; payload: StellarTransactionError; rollbackResult?: TResult | null };

function createReducer<TResult>() {
  return function reducer(
    state: ContractState<TResult>,
    action: Action<TResult>,
  ): ContractState<TResult> {
    switch (action.type) {
      case "RESET":
        return {
          status: "idle",
          hash: null,
          result: null,
          error: null,
          simulation: null,
          estimatedCost: null,
        };
      case "BUILDING":
        return {
          ...state,
          status: "building",
          error: null,
          simulation: null,
          estimatedCost: null,
          ...(action.optimisticResult !== undefined
            ? { result: action.optimisticResult }
            : {}),
        };
      case "SIMULATION":
        return {
          ...state,
          simulation: action.payload.simulation,
          estimatedCost: action.payload.estimatedCost,
          error: null,
        };
      case "SIGNING":
        return {
          ...state,
          status: "signing",
          simulation: action.payload.simulation,
          estimatedCost: action.payload.estimatedCost,
        };
      case "SUBMITTING":
        return { ...state, status: "submitting" };
      case "POLLING":
        return { ...state, status: "polling" };
      case "SUCCESS":
        return {
          ...state,
          status: "success",
          hash: action.hash,
          result: action.payload,
          error: null,
        };
      case "ERROR":
        return {
          ...state,
          status: "error",
          error: action.payload,
          ...(action.rollbackResult !== undefined ? { result: action.rollbackResult } : {}),
        };
      default:
        return state;
    }
  };
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Wrap contract instantiation + invocation (read and write) behind a single hook,
 * similar to wagmi's useContract.
 * Handles simulation, auth, submission, and status polling in one hook.
 *
 * This hook provides a complete interface for Soroban smart contract interactions,
 * including read-only calls (simulation) and write operations (transaction submission
 * with signing and polling). It handles the full lifecycle from simulation to
 * confirmation.
 *
 * @param contractId - Soroban contract ID (C...) to interact with
 * @param options - Contract call configuration
 * @param options.method - Contract method to call
 * @param options.args - Arguments to pass to the contract method as ScVal array
 * @param options.fee - Fee in stroops (default: BASE_FEE)
 * @param options.timeoutSeconds - Timeout for submission and polling (default: 30)
 * @param options.sorobanRpcServer - Optional custom RPC server instance
 * @param options.onSuccess - Callback fired when transaction is confirmed
 * @param options.onError - Callback fired when an error occurs
 * @param options.parseResult - Function to parse ScVal result to TypeScript type
 * @param options.optimisticResult - Optimistic result to show during transaction
 *
 * @returns Object containing contract interaction methods and state
 * @returns {function} returns.call - Execute contract call (simulate → sign → submit → poll)
 * @returns {function} returns.simulate - Simulate the contract call without submission
 * @returns {string} returns.status - Transaction status: "idle" | "building" | "signing" | "submitting" | "polling" | "success" | "error"
 * @returns {TResult|null} returns.result - Parsed contract result on success
 * @returns {string|null} returns.hash - Transaction hash on success
 * @returns {Error|null} returns.error - Error object if any stage fails
 * @returns {object|null} returns.simulation - Raw simulation response from RPC
 * @returns {object|null} returns.estimatedCost - Estimated resource costs from simulation
 * @returns {boolean} returns.isLoading - True during any async operation
 * @returns {boolean} returns.isSuccess - True when call completed successfully
 * @returns {boolean} returns.isError - True when call failed
 * @returns {function} returns.reset - Reset state back to idle
 *
 * @example
 * ```tsx
 * const { call, status, result, error } = useSorobanContract({
 *   contractId: "CABC...XYZ",
 *   method: "increment",
 *   args: [nativeToScVal(1, { type: "u32" })],
 *   fee: "100",
 *   timeoutSeconds: 30,
 * });
 *
 * return <button onClick={() => call()} disabled={status !== "idle"}>
 *   {status}
 * </button>;
 * ```
 *
 * @example
 * ```tsx
 * // Parse result to TypeScript type
 * const contract = useSorobanContract<number>({
 *   contractId: "CABC...XYZ",
 *   method: "get_value",
 *   parseResult: (scVal) => scVal.u32().toNumber(),
 * });
 * ```
 */
export function useSorobanContract<TResult = unknown>(
  contractId: StellarContractId,
  options: Partial<Omit<ContractCallOptions<TResult>, "contractId">> = {}
): UseContractCallReturn<TResult> {
  const { config } = useStellarContext();
  const { publicKey, networkPassphrase, signTransaction } = useFreighter();

  // Destructure options to avoid dependency on the object reference itself
  const {
    method: baseMethod,
    args: baseArgs = [],
    fee: baseFee = BASE_FEE,
    timeoutSeconds: baseTimeout = 30,
    sorobanRpcServer,
    onSuccess,
    onError,
    parseResult: baseParse,
    optimisticResult: baseOptimisticResult,
  } = options;

  if (sorobanRpcServer) {
    warnDeprecated(
      "useSorobanContract({ sorobanRpcServer })",
      "Passing 'sorobanRpcServer' directly is deprecated and will be removed in v1.0.0. Configure the RPC URL via StellarProvider or pass customNetworkConfig instead.",
      { version: "1.0.0" }
    );
  }

  const reducer = createReducer<TResult>();
  const [state, dispatch] = useReducer(reducer, {
    status: "idle",
    hash: null,
    result: null,
    error: null,
    simulation: null,
    estimatedCost: null,
  });
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const log = useMemo(() => createHookLogger("useSorobanContract"), []);

  useHookActivityDebug({
    name: "useSorobanContract",
    status: state.status,
    error: state.error,
  });

  // Dev-mode-only warning (issue #779): flag contract IDs with no
  // deployed WASM the RPC endpoint can see. This can't attest to the
  // *source* being published/verifiable (there's no on-chain source
  // registry to check against), but catching a contract ID that doesn't
  // resolve to any deployed code at all — a typo, wrong network, or an
  // address that was never actually deployed to — is the checkable subset
  // of that risk, and the most common way this bites someone in practice.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" || !contractId) {
      return;
    }

    let cancelled = false;
    const server = sorobanRpcServer ?? createRpcServer(config);

    // A failure in this advisory check must never break the hook itself.
    Promise.resolve()
      .then(() => server.getContractWasmByContractId(contractId))
      .then((wasm) => {
        if (!cancelled && !wasm) {
          log.warnByDefault(
            `No deployed WASM found for contract ID "${contractId}" ` +
              `on ${config.sorobanRpcUrl}. Double-check the contract ID and network before signing.`
          );
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          log.warnByDefault(
            `Could not verify contract ID "${contractId}" against ` +
              `${config.sorobanRpcUrl} — it may not be deployed on this network. ` +
              `Double-check the contract ID and network before signing.`,
            { contractId, error }
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [contractId, sorobanRpcServer, config.sorobanRpcUrl, config.rpcHeaders]);

  const estimateFromSimulation = useCallback(
    (
      simulation: rpc.Api.SimulateTransactionResponse,
    ): SorobanSimulationEstimate => {
      const simulationRecord = simulation as unknown as Record<string, unknown>;
      const cost =
        "cost" in simulationRecord ? simulationRecord.cost ?? null : null;
      const costRecord =
        typeof cost === "object" && cost !== null
          ? (cost as Record<string, unknown>)
          : null;

      const resourceFeeCandidate =
        simulationRecord.minResourceFee ??
        simulationRecord.resourceFee ??
        costRecord?.resourceFee ??
        costRecord?.fee ??
        null;
      const instructionsCandidate =
        costRecord?.cpuInsns ??
        costRecord?.instructions ??
        costRecord?.instructionCount ??
        null;

      return {
        resourceFee:
          typeof resourceFeeCandidate === "string" ||
          typeof resourceFeeCandidate === "number"
            ? String(resourceFeeCandidate)
            : null,
        instructions:
          typeof instructionsCandidate === "string" ||
          typeof instructionsCandidate === "number"
            ? instructionsCandidate
            : null,
        cost,
      };
    },
    [],
  );

  const call = useCallback(
    async (overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>): Promise<TResult | null> => {
      const {
        method = baseMethod,
        args = baseArgs,
        fee = baseFee,
        timeoutSeconds = baseTimeout,
        parseResult = baseParse,
        optimisticResult = baseOptimisticResult,
      } = overrides || {};

      const previousResult = stateRef.current.result;

      if (!publicKey) {
        const err: StellarTransactionError = {
          type: "network",
          message: "No wallet connected. Call useFreighter().connect() first.",
        };
        dispatch({ type: "ERROR", payload: err, rollbackResult: previousResult });
        onError?.(err);
        return null;
      }

      try {
        // ── 0. Validate inputs ───────────────────────────────────────────────
        validateContractId(contractId);

        // ── 1. Build ──────────────────────────────────────────────────────────
        dispatch({
          type: "BUILDING",
          ...(optimisticResult !== undefined ? { optimisticResult } : {}),
        });

        // rpc is the correct namespace in @stellar/stellar-sdk@13 (previously SorobanRpc)
        const server = sorobanRpcServer ?? createRpcServer(config);
        const contract = new Contract(contractId);

        // Convert plain JS values to ScVals if needed
        const scArgs = args.map((a) =>
          a instanceof xdr.ScVal ? a : nativeToScVal(a),
        );

        const account = await server.getAccount(publicKey);
        const passphrase = networkPassphrase ?? config.networkPassphrase;

        const tx = new TransactionBuilder(account, {
          fee: fee.toString(),
          networkPassphrase: passphrase,
        })
          .addOperation(contract.call(method!, ...scArgs))
          .setTimeout(timeoutSeconds)
          .build();

        // ── 2. Simulate ───────────────────────────────────────────────────────
        const simResult = await server.simulateTransaction(tx);

        if (rpc.Api.isSimulationError(simResult)) {
          const err: StellarTransactionError = {
            type: "network",
            message: `Simulation failed: ${simResult.error}`,
          };
          dispatch({ type: "ERROR", payload: err, rollbackResult: previousResult });
          onError?.(err);
          return null;
        }

        const estimatedCost = estimateFromSimulation(simResult);

        const preparedTx = rpc.assembleTransaction(tx, simResult).build();

        // ── 3. Sign ───────────────────────────────────────────────────────────
        dispatch({
          type: "SIGNING",
          payload: { simulation: simResult, estimatedCost },
        });

        const signedXdr = await signTransaction(unsafeAsXdrString(preparedTx.toXDR()), {
          networkPassphrase: passphrase,
        });

        const signedTx = TransactionBuilder.fromXDR(
          signedXdr,
          passphrase,
        ) as Transaction;

        // ── 4. Submit ─────────────────────────────────────────────────────────
        dispatch({ type: "SUBMITTING" });

        const sendResult = await server.sendTransaction(signedTx);

        if (sendResult.status === "ERROR") {
          const err: StellarTransactionError = {
            type: "network",
            message: `Submission failed: ${JSON.stringify(sendResult.errorResult)}`,
          };
          dispatch({ type: "ERROR", payload: err, rollbackResult: previousResult });
          onError?.(err);
          return null;
        }

        const txHash = sendResult.hash;

        // ── 5. Poll ───────────────────────────────────────────────────────────
        dispatch({ type: "POLLING" });

        let attempt = 0;
        const deadline = Date.now() + timeoutSeconds * 1000;

        while (Date.now() < deadline) {
          await sleep(backoff(attempt));
          attempt++;

          const getResult = await server.getTransaction(txHash);

          if (getResult.status === rpc.Api.GetTransactionStatus.SUCCESS) {
            // Extract the return value from the meta
            let parsed: TResult = txHash as TResult;

            if (getResult.resultMetaXdr) {
              try {
                const meta = xdr.TransactionMeta.fromXDR(getResult.resultMetaXdr.toXDR());
                const v3 = meta.v3();
                const sorobanMeta = v3.sorobanMeta();
                if (sorobanMeta) {
                  const scVal = sorobanMeta.returnValue();
                  parsed = parseResult 
                    ? parseResult(scVal) 
                    : scVal as unknown as TResult;
                }
              } catch {
                // Non-fatal: return the hash as fallback
              }
            }

            dispatch({ type: "SUCCESS", payload: parsed, hash: asTxHash(txHash) });
            onSuccess?.(parsed);
            return parsed;
          }

          if (getResult.status === rpc.Api.GetTransactionStatus.FAILED) {
            const err: StellarTransactionError = {
              type: "transaction",
              resultCode: "unknown",
              message: `Transaction failed on-chain`,
            };
            dispatch({ type: "ERROR", payload: err, rollbackResult: previousResult });
            onError?.(err);
            return null;
          }
        }

        // Polling timed out
        const timeoutErr: StellarTransactionError = {
          type: "timeout",
          message: `Transaction polling timed out after ${timeoutSeconds}s. Transaction may have been dropped from the queue: ${txHash}`,
        };
        dispatch({ type: "ERROR", payload: timeoutErr, rollbackResult: previousResult });
        onError?.(timeoutErr);
        return null;
      } catch (err) {
        // Determine error type based on error message
        let error: StellarTransactionError;
        const message = err instanceof Error ? err.message : String(err);

        if (
          message.includes("NetworkError") ||
          message.includes("ECONNREFUSED") ||
          message.includes("ENOTFOUND") ||
          message.includes("network") ||
          message.includes("fetch") ||
          message.includes("timeout") && !message.includes("polling")
        ) {
          error = {
            type: "network",
            message: `Network error: ${message}`,
          };
        } else {
          error = {
            type: "network",
            message: `Unexpected error: ${message}`,
          };
        }

        dispatch({ type: "ERROR", payload: error, rollbackResult: previousResult });
        onError?.(error);
        return null;
      }
    },
    [contractId, baseMethod, baseArgs, baseFee, baseTimeout, sorobanRpcServer, onSuccess, onError, baseParse, publicKey, networkPassphrase, signTransaction, config, estimateFromSimulation],
  );

  const simulate = useCallback(
    async (overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>): Promise<rpc.Api.SimulateTransactionResponse> => {
      const {
        method = baseMethod,
        args = baseArgs,
        fee = baseFee,
        timeoutSeconds = baseTimeout,
      } = overrides || {};

      if (!publicKey) {
        throw new Error("No wallet connected. Call useFreighter().connect() first.");
      }

      try {
        validateContractId(contractId);
        const server = sorobanRpcServer ?? createRpcServer(config);
        const contract = new Contract(contractId);

        // Convert plain JS values to ScVals if needed
        const scArgs = args.map((a) =>
          a instanceof xdr.ScVal ? a : nativeToScVal(a)
        );

        const account = await server.getAccount(publicKey);
        const passphrase = networkPassphrase ?? config.networkPassphrase;

        const tx = new TransactionBuilder(account, {
          fee: String(fee),
          networkPassphrase: passphrase,
        })
          .addOperation(contract.call(method!, ...scArgs))
          .setTimeout(timeoutSeconds)
          .build();

        // Forward to RPC preflight endpoint
        const simulation = await server.simulateTransaction(tx);

        if (!rpc.Api.isSimulationError(simulation)) {
          dispatch({
            type: "SIMULATION",
            payload: {
              simulation,
              estimatedCost: estimateFromSimulation(simulation),
            },
          });
        }

        return simulation;
      } catch (err) {
        // Gracefully bubble up construction or RPC errors
        throw err instanceof Error ? err : new Error(String(err));
      }
    },
    [contractId, baseMethod, baseArgs, baseFee, baseTimeout, sorobanRpcServer, publicKey, networkPassphrase, config, estimateFromSimulation]
  );

  const query = useCallback(
    async (overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>): Promise<TResult | null> => {
      const parseResult = overrides?.parseResult ?? baseParse;
      dispatch({ type: "BUILDING" });
      try {
        const sim = await simulate(overrides);
        if (rpc.Api.isSimulationError(sim)) {
          const err: StellarTransactionError = {
            type: "network",
            message: `Simulation failed: ${sim.error}`,
          };
          dispatch({ type: "ERROR", payload: err });
          return null;
        }
        
        let parsed: TResult | null = null;
        if (sim.result) {
          const scVal = sim.result.retval;
          parsed = parseResult ? parseResult(scVal) : scVal as unknown as TResult;
        }

        dispatch({ type: "SUCCESS", payload: parsed as TResult, hash: unsafeAsTxHash("simulation") });
        return parsed;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const error: StellarTransactionError = {
          type: "network",
          message: `Query failed: ${message}`,
        };
        dispatch({ type: "ERROR", payload: error });
        return null;
      }
    },
    [baseParse, simulate]
  );

  const read = useCallback(
    async (
      method: string,
      args: unknown[] = [],
      overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
    ): Promise<TResult | null> => {
      const scArgs = args.map((a) => (a instanceof xdr.ScVal ? a : nativeToScVal(a)));
      return query({ method, args: scArgs, ...overrides });
    },
    [query]
  );

  const write = useCallback(
    async (
      method: string,
      args: unknown[] = [],
      overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
    ): Promise<TResult | null> => {
      const scArgs = args.map((a) => (a instanceof xdr.ScVal ? a : nativeToScVal(a)));
      return call({ method, args: scArgs, ...overrides });
    },
    [call]
  );

  const invoke = write;

  const reset = useCallback(() => dispatch({ type: "RESET" }), []);

  return {
    ...state,
    read,
    write,
    invoke,
    isLoading: !["idle", "success", "error"].includes(state.status),
    isSuccess: state.status === "success",
    isError: state.status === "error",
    call,
    simulate,
    query,
    /**
     * Dry-run / simulate-only façade. Functionally identical to `query`
     * (both perform a `simulateTransaction` RPC call and parse the retval,
     * neither signs nor submits anything); kept as a separate method name
     * so call sites that conceptually PREVIEW a transaction — gas
     * estimation, form validation, "Confirm" screens with computed effects
     * — read more clearly. See {@link UseContractCallReturn}.
     */
    dryRun: query,
    reset,
  };
}
