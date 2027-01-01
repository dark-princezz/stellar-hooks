/**
 * @file index.ts
 * @description Common type definitions for the stellar-hooks library.
 * @package stellar-hooks
 * @license MIT
 *
 * @internal
 * These types are re-exported from the `stellar-hooks` root. Import from
 * there, not from this internal path.
 */

import type { Horizon, xdr } from "@stellar/stellar-sdk";
import type * as rpc from "@stellar/stellar-sdk/rpc";
import type { CacheAdapter } from "../utils/cacheAdapter";
import type { TransactionMiddleware } from "../middleware";
import type { CustomWalletAdapterInput } from "../wallets/types";
import type { StorageAdapter } from "../utils/storageAdapter";
import type { EndpointSelectionOptions } from "../utils/endpointSelection";
import type { RpcHeaders } from "../utils/rpcHeaders";
import type { HookLoggingConfig } from "../utils/logger";
import type { TracingConfig } from "../utils/tracing";

// ─── Network ──────────────────────────────────────────────────────────────────

/**
 * Identifies the Stellar network to connect to.
 *
 * @example
 * ```ts
 * const network: StellarNetwork = "testnet";
 * switchNetwork("mainnet");
 * ```
 */
export type StellarNetwork = "mainnet" | "testnet" | "futurenet" | "custom";

/**
 * Endpoint configuration for a Stellar network preset.
 *
 * @example
 * ```ts
 * const config: NetworkConfig = NETWORK_CONFIGS.testnet;
 * console.log(config.horizonUrl); // "https://horizon-testnet.stellar.org"
 * ```
 */
/**
 * Network configuration for a non-custom (preset) network.
 * This is kept separate so `custom` configs remain discriminated.
 */
export interface PresetNetworkConfig {
  /** The preset network identifier (`"mainnet"`, `"testnet"`, or `"futurenet"`). */
  network: Exclude<StellarNetwork, "custom">;
  /** Horizon REST API endpoint URL for this network. */
  horizonUrl: string;
  /**
   * Ordered Horizon fallback URLs tried (primary first) when the primary
   * Horizon endpoint fails or times out. Presets ship an empty list; supply
   * your own via provider props for self-hosted mirrors.
   */
  horizonFallbackUrls?: readonly string[] | undefined;
  /** Soroban RPC endpoint URL for contract simulation and submission. */
  sorobanRpcUrl: string;
  /**
   * Ordered Soroban RPC fallback URLs tried (primary first) when the primary
   * RPC endpoint fails or times out. Presets ship an empty list.
   */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /** Stellar network passphrase used when signing transactions. */
  networkPassphrase: string;
  /**
   * Optional custom headers forwarded on every Soroban RPC request (for example
   * an `Authorization` header for an authenticated provider). Never persisted.
   *
   * SECURITY: values are visible to anyone using your app. Do not ship private
   * API keys to browsers; point `sorobanRpcUrl` at a backend proxy instead.
   * See docs/guides/rpc-custom-headers.md.
   */
  rpcHeaders?: RpcHeaders | undefined;
  /** Optional custom headers forwarded on every Horizon request. Never persisted. */
  horizonHeaders?: RpcHeaders | undefined;
}

/**
 * Union of preset or custom network configuration. When `network === "custom"`
 * the `CustomNetworkConfig` shape is enforced by the discriminant.
 */
export type NetworkConfig = PresetNetworkConfig | CustomNetworkConfig;

import {
  type StellarPublicKey,
  type StellarContractId,
  type StellarXdrString,
  type StellarTxHash,
  type StellarAssetIssuer,
  type WholeUnitAmount,
  type StroopAmount,
  type Amount,
  asPublicKey,
  asContractId,
  asXdrString,
  asTxHash,
  asAssetIssuer,
  asWholeUnitAmount,
  asStroopAmount,
  unsafeAsPublicKey,
  unsafeAsContractId,
  unsafeAsXdrString,
  unsafeAsTxHash,
  unsafeAsAssetIssuer,
  unsafeAsWholeUnitAmount,
  unsafeAsStroopAmount,
} from "./branded";

export {
  type StellarPublicKey,
  type StellarContractId,
  type StellarXdrString,
  type StellarTxHash,
  type StellarAssetIssuer,
  type WholeUnitAmount,
  type StroopAmount,
  type Amount,
  asPublicKey,
  asContractId,
  asXdrString,
  asTxHash,
  asAssetIssuer,
  asWholeUnitAmount,
  asStroopAmount,
  unsafeAsPublicKey,
  unsafeAsContractId,
  unsafeAsXdrString,
  unsafeAsTxHash,
  unsafeAsAssetIssuer,
  unsafeAsWholeUnitAmount,
  unsafeAsStroopAmount,
};

/**
 * Endpoint configuration for a private or self-hosted Stellar network.
 *
 * Pass this object to the `customConfig` prop when {@link StellarProviderProps.network}
 * is `"custom"`.
 *
 * @example
 * ```tsx
 * <StellarProvider
 *   network="custom"
 *   customConfig={{
 *     network: "custom",
 *     horizonUrl: "https://my-horizon.example.com",
 *     sorobanRpcUrl: "https://my-rpc.example.com",
 *     networkPassphrase: "My Network ; 2024",
 *   }}
 * >
 *   ...
 * </StellarProvider>
 * ```
 */
export interface CustomNetworkConfig {
  /** Must be `"custom"` when supplying a custom network configuration. */
  network: "custom";
  /**
   * Horizon REST API base URL for this network.
   * @example "https://my-horizon.example.com"
   */
  horizonUrl: string;
  /**
   * Ordered Horizon fallback URLs tried (primary first) when the primary
   * Horizon endpoint fails or times out.
   */
  horizonFallbackUrls?: readonly string[] | undefined;
  /**
   * Soroban RPC endpoint URL for contract simulation and submission.
   * @example "https://my-rpc.example.com"
   */
  sorobanRpcUrl: string;
  /**
   * Ordered Soroban RPC fallback URLs tried (primary first) when the primary
   * RPC endpoint fails or times out.
   */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /**
   * Stellar network passphrase used when signing transactions.
   * @example "My Network ; 2024"
   */
  networkPassphrase: string;
  /**
   * Optional custom headers forwarded on every Soroban RPC request (for example
   * an `Authorization` header for an authenticated provider). Never persisted.
   *
   * SECURITY: values are visible to anyone using your app. Do not ship private
   * API keys to browsers; point `sorobanRpcUrl` at a backend proxy instead.
   * See docs/guides/rpc-custom-headers.md.
   */
  rpcHeaders?: RpcHeaders | undefined;
  /** Optional custom headers forwarded on every Horizon request. Never persisted. */
  horizonHeaders?: RpcHeaders | undefined;
}

/**
 * Configuration options for the `useOffers` hook.
 */
export interface UseOffersOptions {
  /** Whether the hook should actively fetch data. @default true */
  enabled?: boolean;
  /** Interval in milliseconds to automatically refetch offers. */
  refetchInterval?: number;
  /** Maximum number of offer records to fetch per page. */
  limit?: number;
}

/**
 * Return value of the `useOffers` hook.
 */
export interface UseOffersReturn {
  /** Array of offer records from Horizon. */
  offers: Horizon.ServerApi.OfferRecord[];
  /** `true` while the initial fetch is in flight. */
  isLoading: boolean;
  /** Most recent fetch error, or `null`. */
  error: Error | null;
  /** Manually trigger a re-fetch of the current page. */
  refetch: () => Promise<void>;
  /** Fetch the next page of offers. */
  nextPage: () => Promise<void>;
  /** Fetch the previous page of offers. */
  prevPage: () => Promise<void>;
}

// Re-export new hook types so consumers can import from "stellar-hooks"
export type {
  TradeRecord,
  UseTradesOptions,
  UseTradesReturn,
} from "../hooks/useTrades";

export type {
  OrderBookLevel,
  OrderBookRecord,
  UseOrderBookOptions,
  UseOrderBookReturn,
} from "../hooks/useOrderBook";

export type {
  PathRecord,
  UseStrictSendPathsOptions,
  UseStrictSendPathsReturn,
} from "../hooks/useStrictSendPaths";

/**
 * Pre-configured network settings for built-in Stellar networks.
 * Use these to access Horizon URLs, Soroban RPC endpoints, and network passphrases
 * for mainnet, testnet, and futurenet.
 */
export const NETWORK_CONFIGS: Record<Exclude<StellarNetwork, "custom">, NetworkConfig> = {
  mainnet: {
    network: "mainnet",
    horizonUrl: "https://horizon.stellar.org",
    horizonFallbackUrls: [],
    sorobanRpcUrl: "https://mainnet.sorobanrpc.com",
    sorobanRpcFallbackUrls: [],
    networkPassphrase: "Public Global Stellar Network ; September 2015",
  },
  testnet: {
    network: "testnet",
    horizonUrl: "https://horizon-testnet.stellar.org",
    horizonFallbackUrls: [],
    sorobanRpcUrl: "https://soroban-testnet.stellar.org",
    sorobanRpcFallbackUrls: [],
    networkPassphrase: "Test SDF Network ; September 2015",
  },
  futurenet: {
    network: "futurenet",
    horizonUrl: "https://horizon-futurenet.stellar.org",
    horizonFallbackUrls: [],
    sorobanRpcUrl: "https://rpc-futurenet.stellar.org",
    sorobanRpcFallbackUrls: [],
    networkPassphrase: "Test SDF Future Network ; October 2022",
  },
};

// ─── Account ──────────────────────────────────────────────────────────────────

/**
 * Parsed Stellar account data returned by `useStellarAccount`.
 *
 * @example
 * ```ts
 * const { account } = useStellarAccount(publicKey);
 * console.log(account?.sequence);       // "12345678"
 * console.log(account?.balances[0].balance); // "100.0000000"
 * ```
 */
export interface StellarAccountData {
  /** Stellar public key (G...) that identifies this account. */
  accountId: StellarPublicKey;
  /** All balances held by this account (native XLM + issued assets). */
  balances: StellarBalance[];
  /** Current sequence number, incremented with each transaction. */
  sequence: string;
  /** Number of sub-entries (trustlines, offers, signers, data entries) consuming base reserves. */
  subentryCount: number;
  /** Number of entries this account is being sponsored for by other accounts. */
  numSponsored: number;
  /** Number of entries this account is sponsoring for other accounts. */
  numSponsoring: number;
  /** Operation weight thresholds required for low, medium, and high security operations. */
  thresholds: {
    /** Weight required for low-security operations (e.g. AllowTrust). */
    lowThreshold: number;
    /** Weight required for medium-security operations (e.g. Payment). */
    medThreshold: number;
    /** Weight required for high-security operations (e.g. SetOptions, AccountMerge). */
    highThreshold: number;
  };
  /** Authorization flags controlling how this account's issued assets behave. */
  flags: {
    /** When true, the issuer must approve each trustline before the holder can receive the asset. */
    authRequired: boolean;
    /** When true, the issuer can revoke existing trustlines to freeze assets. */
    authRevocable: boolean;
    /** When true, none of the authorization flags can ever be changed. */
    authImmutable: boolean;
    /** When true, the issuer can claw back (burn) the asset from any holder's account. */
    authClawbackEnabled: boolean;
  };
  /**
   * The original, unprocessed Horizon API response.
   * Use this to access any Horizon fields not mapped above (e.g. `data`, `signers`, `_links`).
   */
  raw: Horizon.AccountResponse;
}

/**
 * A single balance entry from a Stellar account.
 *
 * The `balance`, `buyingLiabilities`, and `sellingLiabilities` fields are
 * branded as {@link WholeUnitAmount} — whole-unit values with up to 7 decimal
 * places — so the TypeScript compiler prevents them from being accidentally
 * mixed with stroop amounts (e.g. transaction fees).
 *
 * @example
 * ```ts
 * const { xlmBalance } = useStellarBalance(publicKey);
 * if (xlmBalance) {
 *   console.log(xlmBalance.balance);      // "100.0000000" (WholeUnitAmount)
 *   console.log(xlmBalance.balanceFloat); // 100
 *   console.log(xlmBalance.isNative);     // true
 * }
 * ```
 */
export interface StellarBalance {
  /** Horizon asset type string (e.g. `"native"`, `"credit_alphanum4"`, `"credit_alphanum12"`). */
  assetType: string;
  /** Asset code (e.g. `"USDC"`). Undefined for native XLM. */
  assetCode?: string;
  /** Issuer public key (G...) for non-native assets. Undefined for native XLM. */
  assetIssuer?: StellarAssetIssuer;
  /**
   * Balance as a branded {@link WholeUnitAmount} string with up to 7 decimal places
   * (e.g. `"100.0000000"`).
   *
   * The `WholeUnitAmount` brand prevents this from being passed directly to
   * APIs or arithmetic that expect stroops, catching unit-mismatch bugs at compile time.
   */
  balance: WholeUnitAmount;
  /** Balance pre-parsed as a floating-point number for convenience (e.g. `100`). */
  balanceFloat: number;
  /**
   * Outstanding buy-side liabilities (amount reserved in open buy offers),
   * expressed as a {@link WholeUnitAmount}.
   */
  buyingLiabilities: WholeUnitAmount;
  /**
   * Outstanding sell-side liabilities (amount reserved in open sell offers),
   * expressed as a {@link WholeUnitAmount}.
   */
  sellingLiabilities: WholeUnitAmount;
  /** Trustline limit for non-native assets. Undefined for native XLM. */
  limit?: WholeUnitAmount;
  /** `true` when this entry represents the native XLM balance. */
  isNative: boolean;
}

// ─── Discriminated Union Hook States (#830) ───────────────────────────────────

/**
 * A discriminated union representing the three possible states of a read hook:
 * loading, error, or success. Replaces separate `isLoading / error / data`
 * flags with a single `status` discriminant, enabling exhaustive `switch`
 * statements and narrowing of `data` and `error` in each branch.
 *
 * @typeParam T - The shape of the successfully loaded data.
 *
 * @example
 * ```tsx
 * import type { HookState } from "stellar-hooks";
 * import { useStellarAccount } from "stellar-hooks";
 *
 * function AccountCard({ publicKey }: { publicKey: string }) {
 *   const state = useStellarAccount(publicKey).state;
 *   switch (state.status) {
 *     case "loading": return <Spinner />;
 *     case "error":   return <p>Error: {state.error.message}</p>;
 *     case "success": return <p>Seq: {state.data.sequence}</p>;
 *   }
 * }
 * ```
 */
export type HookState<T> =
  | {
      /** The hook is fetching data for the first time. */
      status: "loading";
      data: null;
      error: null;
    }
  | {
      /** The most recent fetch failed and no data is available. */
      status: "error";
      data: null;
      error: Error;
    }
  | {
      /** Data was successfully fetched. */
      status: "success";
      data: T;
      error: null;
    };

/**
 * Like {@link HookState} but includes a `"refetching"` state for hooks that
 * support background re-validation while keeping previously loaded data visible.
 *
 * @typeParam T - The shape of the successfully loaded data.
 *
 * @example
 * ```tsx
 * const state = useStellarBalance(publicKey).state;
 * switch (state.status) {
 *   case "loading":    return <Spinner />;
 *   case "error":      return <ErrorBanner error={state.error} />;
 *   case "refetching": return <BalanceCard data={state.data} stale />;
 *   case "success":    return <BalanceCard data={state.data} />;
 * }
 * ```
 */
export type HookStateWithRefetch<T> =
  | HookState<T>
  | {
      /**
       * Previously-loaded data is still shown while a background re-fetch runs.
       * Unlike `"loading"`, `data` is never `null` here.
       */
      status: "refetching";
      data: T;
      error: null;
    };

// ─── Wallet / Freighter ───────────────────────────────────────────────────────

/**
 * State snapshot of the Freighter browser extension wallet.
 *
 * @example
 * ```ts
 * const { isInstalled, isConnected, publicKey } = useFreighter();
 * if (!isInstalled) return <p>Install Freighter</p>;
 * if (!isConnected) return <button onClick={connect}>Connect</button>;
 * return <p>{publicKey}</p>;
 * ```
 */
export interface FreighterState {
  /** Whether the Freighter browser extension is detected in the current environment. */
  isInstalled: boolean;
  /** Whether the user has granted the dApp access to their Freighter wallet. */
  isConnected: boolean;
  /** Connected wallet's Stellar public key (G...), or `null` when not connected. */
  publicKey: StellarPublicKey | null;
  /** Network name reported by Freighter (e.g. `"TESTNET"`), or `null` when unavailable. */
  network: string | null;
  /** Network passphrase reported by Freighter, or `null` when unavailable. */
  networkPassphrase: string | null;
  /** `true` when Freighter's network passphrase differs from the app's expected network. */
  networkPassphraseMismatch: boolean;
  /** Actionable warning message when {@link networkPassphraseMismatch} is `true`; otherwise `null`. */
  networkPassphraseWarning: string | null;
  /** `true` while the initial Freighter detection or a connect/disconnect call is in progress. */
  isLoading: boolean;
  /** Most recent error from a Freighter interaction, or `null`. */
  error: Error | null;
}

/**
 * Configuration options for the `useFreighter` hook.
 */
export interface UseFreighterOptions {
  /**
   * Expected Stellar network passphrase for this dApp.
   * Defaults to the {@link StellarProvider} config when the hook runs inside the provider.
   */
  expectedNetworkPassphrase?: string;
  /**
   * When `true`, the hook checks `isAllowed()` on mount and silently
   * reconnects if the user previously granted access — no popup prompt.
   * @default false
   */
  autoConnect?: boolean;
}

/**
 * Return value of the `useFreighter` hook.
 * Extends {@link FreighterState} with wallet interaction methods.
 */
export interface UseFreighterReturn extends FreighterState {
  /** `true` while a `signMessage()` call is in flight. */
  isSigningMessage: boolean;
  /** `true` while the `autoConnect` silent-reconnect check is in flight on mount. */
  isAutoConnecting: boolean;
  /** Request wallet access from the user. Resolves when the user approves or rejects. */
  connect: () => Promise<void>;
  /** Clear the active wallet session (does not revoke permissions in Freighter itself). */
  disconnect: () => void;
  /**
   * Sign a Stellar transaction XDR with the connected Freighter wallet.
   * @example
   * ```ts
   * const signed = await signTransaction(builtXdr, { networkPassphrase });
   * ```
   */
  signTransaction: (xdr: StellarXdrString, opts?: SignTransactionOptions) => Promise<StellarXdrString>;
  /** Sign a Soroban authorization entry preimage XDR with the connected wallet. */
  signAuthEntry: (entryPreimageXdr: StellarXdrString) => Promise<StellarXdrString>;
  /** Sign an arbitrary data blob (e.g. for off-chain login proofs). */
  signBlob: (blob: string, opts?: { accountToSign?: string }) => Promise<string>;
  /**
   * Sign an arbitrary message string (e.g. for sign-in-with-Stellar flows).
   * Sets `isSigningMessage` to `true` while in flight.
   */
  signMessage: (message: string, opts?: { accountToSign?: string }) => Promise<string>;
}

/**
 * Options for signing transactions with Freighter.
 */
export interface SignTransactionOptions {
  /** Override the network passphrase used for signing (defaults to the provider's network). */
  networkPassphrase?: string;
  /** Specific account address to sign with (useful when Freighter has multiple accounts). */
  address?: string;
  /** When `true`, Freighter submits the transaction directly after signing. */
  submit?: boolean;
  /** Custom Horizon URL for Freighter to submit the transaction to. */
  submitUrl?: string;
}

// ─── Transactions ─────────────────────────────────────────────────────────────

/**
 * Distinguishes between different categories of transaction errors.
 * Consumers can now differentiate network failures from on-chain transaction failures.
 *
 * @example
 * ```ts
 * const { error } = useTransaction(...);
 * if (error?.type === 'network') {
 *   console.error("Network issue:", error.message);
 * } else if (error?.type === 'transaction') {
 *   console.error("On-chain failure:", error.resultCode);
 * }
 * ```
 */
export type StellarTransactionError =
  | {
      /** Request never reached the network */
      type: 'network';
      /** Human-readable description of the network error. */
      message: string;
    }
  | {
      /** Transaction submitted but failed on-chain */
      type: 'transaction';
      /** Stellar result code (e.g., `"op_underfunded"`, `"tx_bad_seq"`). */
      resultCode: string;
      /** Human-readable description of the on-chain failure. */
      message: string;
    }
  | {
      /** Operation timed out before completing */
      type: 'timeout';
      /** Human-readable description of the timeout. */
      message: string;
    };

/**
 * Lifecycle stages of a Stellar transaction submission.
 *
 * @example
 * ```ts
 * const { status } = useSorobanContract("C...", { method: "increment" });
 * // "idle" → "building" → "signing" → "submitting" → "polling" → "success" | "error"
 * const isInFlight = status !== "idle" && status !== "success" && status !== "error";
 * ```
 */
export type TransactionStatus =
  | "idle"
  | "building"
  | "signing"
  | "submitting"
  | "polling"
  | "success"
  | "error";

/**
 * Generic transaction state shared by all transactional hooks.
 *
 * @example
 * ```ts
 * const { status, hash, result, error, isLoading, isSuccess, isError } = useSorobanContract(...);
 * if (isSuccess) console.log("tx hash:", hash);
 * if (isError && error?.type === 'network') console.error("Network error");
 * if (isError && error?.type === 'transaction') console.error("On-chain failure:", error.resultCode);
 * ```
 */
export interface TransactionState<TResult = unknown> {
  /** Current lifecycle stage of the transaction. */
  status: TransactionStatus;
  /** Transaction hash returned on successful submission, or `null` before submission. */
  hash: StellarTxHash | null;
  /** Parsed result value from the transaction (e.g. Soroban return value), or `null`. */
  result: TResult | null;
  /** Structured error when the transaction fails, or `null` on success. */
  error: StellarTransactionError | null;
  /** `true` while the transaction is in any in-flight stage (building, signing, submitting, or polling). */
  isLoading: boolean;
  /** `true` when the transaction has been confirmed on-chain. */
  isSuccess: boolean;
  /** `true` when the transaction has failed or an error occurred. */
  isError: boolean;
}

// ─── Soroban Contract ─────────────────────────────────────────────────────────

/**
 * Configuration options for invoking a Soroban contract method.
 */
export interface ContractCallOptions<TResult = unknown> {
  /** Soroban contract address (C...) */
  contractId: StellarContractId;
  /** Name of the Soroban contract method to invoke. */
  method: string;
  /** Arguments to pass to the contract method as ScVal values. */
  args?: xdr.ScVal[];
  /** Fee in stroops. Defaults to 100 */
  fee?: number;
  /** Timeout in seconds. Defaults to 30 */
  timeoutSeconds?: number;
  /** Custom Soroban RPC server instance. If not provided, one is created from the provider config. */
  sorobanRpcServer?: rpc.Server;
  /** Callback fired when the transaction is successfully confirmed. */
  onSuccess?: (result: TResult) => void;
  /** Callback fired when the transaction fails or an error occurs. */
  onError?: ((error: StellarTransactionError) => void) | undefined;
  /**
   * Optional function to parse the raw xdr.ScVal result to your desired TResult type.
   * If not provided, the raw xdr.ScVal is returned (or tx hash as fallback).
   */
  parseResult?: (scVal: xdr.ScVal) => TResult;
  /**
   * Optional optimistic result value to display immediately while the contract call is processing.
   * Automatically rolled back to previous result if the call fails.
   */
  optimisticResult?: TResult;
}

export interface SorobanSimulationEstimate {
  /** Estimated resource fee from simulation, when provided by Soroban RPC. */
  resourceFee: string | null;
  /** Estimated CPU instruction count from simulation, when provided. */
  instructions: string | number | null;
  /** Raw `cost` payload returned by Soroban RPC for advanced inspection. */
  cost: unknown | null;
}

export interface UseContractCallReturn<TResult = unknown>
  extends TransactionState<TResult> {
  /** Execute a read-only / simulate contract call for a given method */
  read: (
    method: string,
    args?: unknown[],
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<TResult | null>;
  /** Execute a write contract call with signing and on-chain submission */
  write: (
    method: string,
    args?: unknown[],
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<TResult | null>;
  /** Alias to write method */
  invoke: (
    method: string,
    args?: unknown[],
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<TResult | null>;
  /** Most recent raw simulation response captured by the hook, or `null`. */
  simulation: rpc.Api.SimulateTransactionResponse | null;
  /** Normalized fee/instruction estimate derived from the latest simulation. */
  estimatedCost: SorobanSimulationEstimate | null;
  /**
   * Execute the contract call (Simulation -> Signing -> Submission -> Polling).
   */
  call: (
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<TResult | null>;
  /**
   * Perform a simulation-only call to read contract state without submitting a transaction.
   * Updates the hook's `result` and `status` upon success.
   */
  query: (
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<TResult | null>;
  /**
   * Dry-run / simulate-only façade for `call`. Functionally identical to
   * `query` (both perform a `simulateTransaction` RPC call and parse the
   * retval; neither signs nor submits anything); kept under a separate
   * name so PREVIEW call sites — gas estimation, form validation, and
   * "Confirm" screens showing computed effects — read more clearly.
   *
   * Equivalent to `query`; prefer `dryRun` when the intent is to PREVIEW
   * a transaction and `query` when reading contract state is the
   * everyday path.
   */
  dryRun: (
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<TResult | null>;
  /**
   * Perform an isolated simulation of the contract call.
   * Returns the raw RPC simulation response including footprint, resource usage, and results.
   * Does not sign or submit a transaction.
   */
  simulate: (
    overrides?: Partial<Omit<ContractCallOptions<TResult>, "contractId">>
  ) => Promise<rpc.Api.SimulateTransactionResponse>;
  reset: () => void;
}

// ─── Ledger Entry ─────────────────────────────────────────────────────────────

/**
 * State snapshot for ledger entry queries.
 * Used by hooks that fetch Soroban ledger entries via RPC.
 */
export interface LedgerEntryState {
  /** The raw ledger entry result from Soroban RPC, or `null` if not yet fetched or not found. */
  data: rpc.Api.LedgerEntryResult | null;
  /** `true` while the initial ledger entry fetch is in flight. */
  isLoading: boolean;
  /** `true` while a manual refetch (or polling tick) is in flight after the first load. */
  isRefetching: boolean;
  /** Most recent fetch error, or `null`. */
  error: Error | null;
  /** Manually trigger a re-fetch of the ledger entry. */
  refetch: () => Promise<void>;
  /** Timestamp of the most recent successful fetch, or `null` if never fetched. */
  lastFetchedAt: Date | null;
}

// ─── Write Hook Lifecycle Callbacks ──────────────────────────────────────────

/**
 * Context passed to `onBeforeSubmit` lifecycle callback before transaction submission.
 */
export interface BeforeSubmitContext<T = unknown> {
  /** Submission mode: "classic" (Horizon) or "soroban" (RPC) */
  mode?: "classic" | "soroban";
  /** Pre-signed transaction XDR string, if already signed at this stage */
  signedXdr?: StellarXdrString;
  /** Inner transaction XDR string or built XDR */
  xdr?: StellarXdrString;
  /** Hook-specific payload or operations */
  payload?: T;
  [key: string]: unknown;
}

/**
 * Context passed to `onAfterSubmit` lifecycle callback after transaction submission finishes or fails.
 */
export interface AfterSubmitContext<T = unknown> {
  /** Submission mode: "classic" (Horizon) or "soroban" (RPC) */
  mode?: "classic" | "soroban";
  /** Pre-signed transaction XDR string */
  signedXdr?: StellarXdrString;
  /** Inner transaction XDR string */
  xdr?: StellarXdrString;
  /** Confirmed transaction hash on success, or null */
  hash?: string | null;
  /** Error object if submission or polling failed, or null */
  error?: StellarTransactionError | Error | null;
  /** Whether the transaction confirmed successfully */
  isSuccess: boolean;
  /** Hook-specific payload or operations */
  payload?: T;
  [key: string]: unknown;
}

/**
 * Callback invoked before transaction submission.
 * Returning `false` (or a Promise resolving to `false`) cancels/aborts the submission cleanly.
 */
export type OnBeforeSubmitCallback<T = unknown> = (
  context: BeforeSubmitContext<T>
) => Promise<boolean | void> | boolean | void;

/**
 * Callback invoked after transaction submission completes (either successfully or with error).
 */
export type OnAfterSubmitCallback<T = unknown> = (
  context: AfterSubmitContext<T>
) => Promise<void> | void;

/**
 * Common lifecycle callback options for write hooks.
 */
export interface WriteHookLifecycleOptions<T = unknown> {
  /**
   * Callback fired before transaction submission.
   * Can be used to show confirmation modals or trigger analytics.
   * Return `false` to cancel submission.
   */
  onBeforeSubmit?: OnBeforeSubmitCallback<T>;
  /**
   * Callback fired after transaction submission completes or errors.
   * Can be used for post-submission analytics or cleanup.
   */
  onAfterSubmit?: OnAfterSubmitCallback<T>;
  /** Callback fired when the transaction is successfully confirmed. */
  onSuccess?: (hash: string) => void;
  /** Callback fired when the transaction fails or an error occurs. */
  onError?: ((error: StellarTransactionError) => void) | undefined;
}

// ─── Provider ─────────────────────────────────────────────────────────────────

/**
 * Everything an app needs to configure stellar-hooks, in one object.
 * All fields mirror the corresponding provider props.
 */
export interface CreateConfigParameters {
  tracing?: TracingConfig | undefined;
  logging?: HookLoggingConfig | undefined;
  /** Built-in preset (`testnet`, `mainnet`, `futurenet`) or `"custom"`. */
  network?: StellarNetwork | undefined;
  /** Endpoints and passphrase for a private network. Implies `network: "custom"` when `network` is omitted. */
  customConfig?: CustomNetworkConfig | undefined;
  /** Horizon URL override for any network. */
  horizonUrl?: string | undefined;
  /** Soroban RPC URL override for any network. */
  sorobanRpcUrl?: string | undefined;
  /** Network passphrase override for any network. */
  networkPassphrase?: string | undefined;
  /** Ordered Horizon fallback URLs. */
  horizonFallbackUrls?: readonly string[] | undefined;
  /** Ordered Soroban RPC fallback URLs. */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /** Additional Horizon endpoints measured by the endpoint selector. */
  horizonUrls?: readonly string[] | undefined;
  /** Additional Soroban RPC endpoints measured by the endpoint selector. */
  sorobanRpcUrls?: readonly string[] | undefined;
  /** Custom headers sent with Soroban RPC requests. Never persisted. */
  rpcHeaders?: RpcHeaders | undefined;
  /** Custom headers sent with Horizon requests. Never persisted. */
  horizonHeaders?: RpcHeaders | undefined;
  /** Wallet adapters or plugins registered for this app. */
  walletAdapters?: CustomWalletAdapterInput[] | undefined;
  /** Custom cache adapter (React Query, SWR, or a custom store). */
  cacheAdapter?: CacheAdapter | undefined;
  /** Outgoing transaction middleware. */
  middleware?: TransactionMiddleware[] | undefined;
  /** Pluggable storage adapter for persisted state. */
  storageAdapter?: StorageAdapter | undefined;
  /** Timing and thresholds for endpoint selection. */
  endpointSelection?: EndpointSelectionOptions | undefined;
}

/** A validated config object returned by `createConfig`. */
export interface StellarConfig extends CreateConfigParameters {
  network: StellarNetwork;
}

// ─── Multi-network client ──────────────────────────────────────────────────────

/**
 * A named, immutable configuration object for one Stellar network.
 *
 * Create one per network with {@link createNetworkClient} and pass them to
 * `<NetworkClientProvider>`.  Each client gets its own React context so hooks
 * inside a `<NetworkClientProvider client={…}>` subtree automatically use
 * that network, while sibling subtrees with different clients use their own.
 *
 * @example
 * ```tsx
 * const mainnet = createNetworkClient({ network: "mainnet" });
 * const testnet = createNetworkClient({ network: "testnet" });
 *
 * // Show testnet and mainnet data side by side:
 * <NetworkClientProvider client={mainnet}>
 *   <MainnetBalance />
 * </NetworkClientProvider>
 * <NetworkClientProvider client={testnet}>
 *   <TestnetBalance />
 * </NetworkClientProvider>
 * ```
 */
export interface NetworkClient {
  /**
   * Stable key that uniquely identifies this client instance. Composed from
   * the network name and a monotonically increasing counter so two clients for
   * the same network are still distinct.
   */
  readonly clientKey: string;
  /** Resolved network identifier. */
  readonly network: StellarNetwork;
  /** The full validated config object used to seed the provider. */
  readonly config: StellarConfig;
}

/**
 * Props for `<NetworkClientProvider>`.
 */
export interface NetworkClientProviderProps {
  /** The network client to use for this provider subtree. */
  client: NetworkClient;
  children: React.ReactNode;
}

/**
 * Props for the `StellarProvider` component.
 * Configures the Stellar network context for all child hooks.
 */
export interface StellarProviderProps {
  /**
   * Validated config from {@link createConfig}. Individual props override the
   * matching config fields.
   */
  config?: StellarConfig;
  /** Built-in preset (`testnet`, `mainnet`, `futurenet`) or `"custom"` for a private network. @default "testnet" */
  network?: StellarNetwork;
  /**
   * Required when `network` is `"custom"`. Describes Horizon, Soroban RPC, and the
   * network passphrase for your deployment.
   */
  customConfig?: CustomNetworkConfig;
  /** Custom headers forwarded on every Soroban RPC request. Never persisted. */
  rpcHeaders?: RpcHeaders;
  /** Custom headers forwarded on every Horizon request. Never persisted. */
  horizonHeaders?: RpcHeaders;
  /** Ordered Horizon fallback URLs tried when the primary Horizon endpoint fails or times out. */
  horizonFallbackUrls?: readonly string[] | undefined;
  /** Ordered Soroban RPC fallback URLs tried when the primary RPC endpoint fails or times out. */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /** Optional custom cache adapter (e.g. React Query, SWR, or custom store). */
  cacheAdapter?: CacheAdapter | undefined;
  /** Optional list of outgoing transaction middleware functions */
  middleware?: TransactionMiddleware[] | undefined;
  /** Optional list of custom third-party wallet adapters or plugins */
  walletAdapters?: CustomWalletAdapterInput[] | undefined;
  /**
   * Optional pluggable storage adapter for persisted state (network selection, custom config).
   * Defaults to `localStorage`. Supply `createAsyncStorageAdapter(AsyncStorage)` for React Native,
   * or `createNullStorageAdapter()` to disable persistence entirely.
   *
   * @example React Native
   * ```tsx
   * import AsyncStorage from "@react-native-async-storage/async-storage";
   * import { createAsyncStorageAdapter } from "stellar-hooks";
   *
   * <StellarProvider storageAdapter={createAsyncStorageAdapter(AsyncStorage)} network="testnet">
   *   <App />
   * </StellarProvider>
   * ```
   */
  storageAdapter?: StorageAdapter | undefined;
  /**
   * More Horizon endpoints for this network. The provider measures them together with
   * the main URL and uses the fastest healthy one.
   */
  horizonUrls?: readonly string[] | undefined;
  /** More Soroban RPC endpoints for this network, selected the same way. */
  sorobanRpcUrls?: readonly string[] | undefined;
  /** Timing and thresholds for endpoint selection. */
  endpointSelection?: EndpointSelectionOptions | undefined;
  /** Optional OpenTelemetry-compatible tracing configuration. Disabled by default. */
  tracing?: TracingConfig | undefined;
  /** Custom hook logger and global / per-hook log levels. */
  logging?: HookLoggingConfig | undefined;
  children: React.ReactNode;
}

/**
 * Props for the `StellarHooksProvider` component.
 * Alternative provider with flexible network configuration options.
 */
export interface StellarHooksProviderProps {
  /**
   * Validated config from {@link createConfig}. Individual props override the
   * matching config fields.
   */
  config?: StellarConfig | undefined;
  /** Built-in preset (`testnet`, `mainnet`, `futurenet`) or `"custom"` for a private network. @default "testnet" */
  network?: StellarNetwork | undefined;
  /** Optional custom Horizon URL to override the network default or define custom. */
  horizonUrl?: string | undefined;
  /** Optional custom Soroban RPC URL to override the network default or define custom. */
  sorobanRpcUrl?: string | undefined;
  /** Optional custom network passphrase to override the network default or define custom. */
  networkPassphrase?: string | undefined;
  /** Custom headers forwarded on every Soroban RPC request. Never persisted. */
  rpcHeaders?: RpcHeaders | undefined;
  /** Custom headers forwarded on every Horizon request. Never persisted. */
  horizonHeaders?: RpcHeaders | undefined;
  /**
   * Ordered Horizon fallback URLs tried (primary first) when the active Horizon
   * endpoint fails or times out. Applies to both preset and custom networks.
   */
  horizonFallbackUrls?: readonly string[] | undefined;
  /**
   * Ordered Soroban RPC fallback URLs tried (primary first) when the active RPC
   * endpoint fails or times out. Applies to both preset and custom networks.
   */
  sorobanRpcFallbackUrls?: readonly string[] | undefined;
  /** Backward compatible custom config object. */
  customConfig?: CustomNetworkConfig | undefined;
  /** Optional custom cache adapter (e.g. React Query, SWR, or custom store). */
  cacheAdapter?: CacheAdapter | undefined;
  /** Optional list of outgoing transaction middleware functions */
  middleware?: TransactionMiddleware[] | undefined;
  /** Optional list of custom third-party wallet adapters or plugins */
  walletAdapters?: CustomWalletAdapterInput[] | undefined;
  /**
   * Optional pluggable storage adapter for persisted state.
   * Defaults to `localStorage`. Supply `createAsyncStorageAdapter(AsyncStorage)` for React Native,
   * or `createNullStorageAdapter()` to disable persistence entirely.
   */
  storageAdapter?: StorageAdapter | undefined;
  /**
   * More Horizon endpoints for this network. The provider measures them together with
   * the main URL and uses the fastest healthy one.
   */
  horizonUrls?: readonly string[] | undefined;
  /** More Soroban RPC endpoints for this network, selected the same way. */
  sorobanRpcUrls?: readonly string[] | undefined;
  /** Timing and thresholds for endpoint selection. */
  endpointSelection?: EndpointSelectionOptions | undefined;
  /** Optional OpenTelemetry-compatible tracing configuration. Disabled by default. */
  tracing?: TracingConfig | undefined;
  /** Custom hook logger and global / per-hook log levels. */
  logging?: HookLoggingConfig | undefined;
  children: React.ReactNode;
}

/**
 * Context value provided by the Stellar provider to all child hooks.
 */
export interface StellarContextValue {
  /** Resolved network configuration (Horizon URL, Soroban RPC URL, passphrase). */
  config: NetworkConfig;
  /** Currently active network identifier. */
  network: StellarNetwork;
  /** Provider-scoped in-memory map for deduplicating in-flight requests. */
  requestCache: Map<string, Promise<unknown>>;
  /**
   * Monotonically increasing counter incremented on every network switch.
   * Hooks compare the epoch at fetch-start vs fetch-end to discard stale
   * responses from a previous network.
   */
  networkEpoch: number;
  /** Optional custom cache adapter for cross-hook caching & deduplication. */
  cacheAdapter?: CacheAdapter | undefined;
  /** Registered transaction middleware for outgoing transactions */
  middleware?: TransactionMiddleware[] | undefined;
  /** Custom third-party wallet adapters configured on the provider */
  walletAdapters?: CustomWalletAdapterInput[] | undefined;
}


export interface HookActivitySnapshot {
  /** Stable internal identifier for a mounted hook instance. */
  id: string;
  /** Hook name shown in the dev overlay. */
  name: string;
  /** Current lifecycle status for the hook instance. */
  status: string;
  /** Most recent error message, if any. */
  lastError: string | null;
  /** Timestamp of the most recent state update. */
  updatedAt: Date;
}

// ─── Stellar Wallets Kit ──────────────────────────────────────────────────────

/**
 * Initialization options for the Stellar Wallets Kit.
 */
export interface WalletsKitOptions {
  /** List of wallet modules to support. Pass `defaultModules()` for all built-in wallets. */
  modules: unknown[];
  /** Pre-select a wallet by its ID (e.g. "freighter"). */
  selectedWalletId?: string;
  /** Stellar network passphrase. Defaults to the StellarProvider network. */
  network?: string;
}

/**
 * State snapshot for the Stellar Wallets Kit integration.
 */
export interface WalletsKitState {
  /** Active wallet public key, or `null` when not connected. */
  publicKey: string | null;
  /** Whether an address is currently connected. */
  isConnected: boolean;
  /** `true` while the connect (authModal) call is in-flight. */
  isConnecting: boolean;
  /** Most recent error from a wallet interaction, or `null`. */
  error: Error | null;
}

/**
 * Return value of the `useWalletsKit` hook.
 * Extends {@link WalletsKitState} with wallet interaction methods.
 */
export interface UseWalletsKitReturn extends WalletsKitState {
  /**
   * Open the Stellar Wallets Kit auth modal so the user can pick a wallet.
   * Resolves with the connected address on success.
   */
  connect: () => Promise<string | null>;
  /** Clear the active address (does not call any wallet SDK disconnect). */
  disconnect: () => void;
  /** Sign a transaction XDR with the active wallet. */
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string }
  ) => Promise<string>;
  /** Sign a Soroban auth entry with the active wallet. */
  signAuthEntry: (
    authEntry: string,
    opts?: { networkPassphrase?: string; address?: string }
  ) => Promise<string>;
  /** Sign a message/blob with the active wallet. */
  signMessage: (
    message: string,
    opts?: { networkPassphrase?: string; address?: string }
  ) => Promise<string>;
}

// ─── WalletConnect v2 ─────────────────────────────────────────────────────────

/**
 * Stellar CAIP-2 chain IDs for WalletConnect namespaces.
 */
export type WalletConnectChain = "stellar:pubnet" | "stellar:testnet";

/**
 * Initialization options for the `useWalletConnect` hook.
 */
export interface WalletConnectOptions {
  /** WalletConnect / Reown project ID from https://cloud.reown.com */
  projectId: string;
  /** App metadata shown in the wallet during connection. */
  metadata: {
    name: string;
    description: string;
    url: string;
    icons: string[];
  };
  /** Stellar chain to request. Defaults to "stellar:testnet". */
  chain?: WalletConnectChain;
  /** Relay URL. Defaults to wss://relay.walletconnect.com */
  relayUrl?: string;
}

/**
 * State snapshot for the WalletConnect integration.
 */
export interface WalletConnectState {
  /** Connected Stellar public key, or `null` when not connected. */
  publicKey: string | null;
  /** Whether an active WalletConnect session exists. */
  isConnected: boolean;
  /** `true` while `connect()` is in-flight (awaiting wallet approval). */
  isConnecting: boolean;
  /** WalletConnect pairing URI — display as a QR code or deep-link while connecting. */
  uri: string | null;
  /** Most recent error from a WalletConnect interaction, or `null`. */
  error: Error | null;
}

/**
 * Return value of the `useWalletConnect` hook.
 * Extends {@link WalletConnectState} with wallet interaction methods.
 */
export interface UseWalletConnectReturn extends WalletConnectState {
  /**
   * Initiate a WalletConnect session. Resolves once the wallet approves.
   * Use the `uri` state to display the QR code/deep-link while awaiting approval.
   */
  connect: () => Promise<string | null>;
  /** Disconnect and delete the active WalletConnect session. */
  disconnect: () => Promise<void>;
  /** Sign a Stellar transaction XDR via the connected wallet. */
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string }
  ) => Promise<string>;
}

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

export {
  // Balance schemas
  BalanceLineNativeSchema,
  BalanceLineAssetSchema,
  BalanceLineLiquidityPoolSchema,
  BalanceLineSchema,
  // Account schemas
  AccountThresholdsSchema,
  AccountFlagsSchema,
  AccountSignerSchema,
  AccountResponseSchema,
  // Parsed account schemas
  StellarBalanceSchema,
  StellarAccountDataSchema,
  // Offer schemas
  OfferAssetSchema,
  OfferRecordSchema,
  OfferCollectionSchema,
  // Orderbook schemas
  OrderbookPriceLevelSchema,
  OrderbookRecordSchema,
  // Transaction schemas
  TransactionSubmissionResponseSchema,
  // Claimable balance schemas
  ClaimantPredicateSchema,
  ClaimantSchema,
  ClaimableBalanceRecordSchema,
  ClaimableBalanceCollectionSchema,
  ParsedClaimableBalanceRecordSchema,
  // Soroban RPC schemas
  SendTransactionResponseSchema,
  GetTransactionResponseSchema,
  SimulateTransactionResponseSchema,
  LedgerEntryResultSchema,
  // Network / config schemas
  StellarNetworkSchema,
  NetworkConfigSchema,
  CustomNetworkConfigSchema,
  // Stellar.toml schemas
  StellarTomlCurrencySchema,
  StellarTomlDataSchema,
  // Validation helpers
  validateHorizonResponse,
  safeValidateHorizonResponse,
} from "./schemas";

export type {
  AccountResponseParsed,
  BalanceLineParsed,
  StellarBalanceParsed,
  StellarAccountDataParsed,
  OfferRecordParsed,
  OrderbookRecordParsed,
  ClaimableBalanceRecordParsed,
  TransactionSubmissionParsed,
  SendTransactionParsed,
  GetTransactionParsed,
  NetworkConfigParsed,
} from "./schemas";
