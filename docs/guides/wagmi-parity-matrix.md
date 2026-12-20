# wagmi → stellar-hooks Parity Matrix

> **Last verified:** stellar-hooks v0.2.0 (2026-12-18)

If you are coming from [wagmi](https://wagmi.sh), this page maps each wagmi hook to the closest stellar-hooks equivalent and says how complete the match is. It is the reference for "can I do this here yet?", and it is the place to look before opening a feature request.

| Status | Meaning |
|:---|:---|
| **Available** | A hook covers the common case with typed results, loading and error state. |
| **Partial** | A hook covers part of the behavior. The notes say what is missing. |
| **Planned** | No equivalent yet. |

Two structural differences explain most gaps. Stellar has no JSON-RPC `eth_*` surface, so "blocks" and "logs" become ledgers and contract events from Horizon and Soroban RPC. And wallets return signed XDR rather than an EIP-1193 provider, so signing flows are hook-based instead of client-based.

## Account and connection

| wagmi | stellar-hooks | Status | Notes |
|:---|:---|:---|:---|
| `useAccount` | `useFreighter`, `useWalletKit`, `useWallet` | Available | `useWallet` normalizes Freighter, Albedo, xBull, Rabet and Stellar Wallets Kit behind one API. |
| `useAccounts` | `useFreighterAccounts`, `useStellarAccounts` | Available | `useStellarAccounts` fetches Horizon accounts in parallel. |
| `useConnect` | `useWalletKit`, `useFreighter`, `useAlbedo`, `useXBull`, `useRabet` | Available | One hook per wallet; `useWallet` selects between them. |
| `useConnections` | `useWalletKit` | Partial | Exposes the active wallet and available wallets, not a connection registry. |
| `useConnectors` | `useWalletsKit`, `useWalletKit` | Partial | Lists `WalletId` values, not connector objects with metadata. |
| `useDisconnect` | `useFreighter().disconnect`, `useWalletKit().disconnect` | Available | |
| `useReconnect` | `useFreighter({ autoConnect: true })`, `useSyncWalletState` | Partial | No cross-tab session restore beyond Freighter auto-connect. |
| `useSwitchAccount` | `useFreighterAccounts` | Partial | Tracks and remembers addresses; switching is done in the wallet UI. |
| `useChainId` | `useStellarNetwork().network`, `useNetwork` | Available | Returns `mainnet`, `testnet`, `futurenet` or a custom network. |
| `useChains` | `useStellarNetwork` | Partial | One active network plus `customNetworkConfig`; no chain list. |
| `useSwitchChain` | `useStellarNetwork().switchNetwork` | Available | |
| `usePublicClient` | `useHorizonServer`, `useSorobanServer` | Available | Returns SDK clients for the configured endpoints. |
| `useWalletClient` | `useFreighter`, `useWalletKit`, `useSignTransaction` | Partial | Signing methods instead of a viem-style client object. |
| `useConnectorClient` | — | Planned | No provider/client abstraction to expose. |

## Balances, tokens and contract reads

| wagmi | stellar-hooks | Status | Notes |
|:---|:---|:---|:---|
| `useBalance` | `useStellarBalance`, `useAssetBalance` | Available | Native XLM or a single asset; `useAssetBalance` can stream updates. |
| `useBalances` | `useStellarAccounts`, `useAssetBalance` | Partial | Compose per-asset hooks; no single multi-asset call. |
| `useReadContract` | `useSorobanRead`, `useLedgerEntry` | Available | Simulate-only calls; `useLedgerEntry` reads raw ledger entries. |
| `useReadContracts` | `useLedgerEntries` | Partial | Batches ledger-key reads, not multiple contract calls. |
| `useInfiniteReadContracts` | — | Planned | Use `useSorobanRead` with your own paging key. |
| `useCall` | `useSorobanRead` | Available | |
| `useStorageAt` | `useContractStorageEntry`, `useContractStorage` | Available | Named storage keys via `useContractStorage`. |
| `useBytecode` | `useLedgerEntry`, `useWasmUpload` | Partial | Read the code entry yourself; no decoded-WASM hook. |
| `useSimulateContract` | `useSorobanSimulate` | Available | Exposes raw simulation results and cost estimates. |

## Contract writes and deployment

| wagmi | stellar-hooks | Status | Notes |
|:---|:---|:---|:---|
| `useWriteContract` | `useSorobanContract` | Available | `call()` runs simulate → sign → submit → poll. |
| `useWriteContracts` | `useMultiOperationTransaction` | Partial | One transaction with several operations, not several independent calls. |
| `useDeployContract` | `useContractDeploy` | Available | Deploys from an uploaded WASM. |
| `useSendTransaction` | `useTransaction` | Available | Builds, signs and submits a transaction envelope. |
| `useSendCalls` | `useMultiOperationTransaction` | Partial | No wallet-level call batching. |
| `useSignTransaction` | `useSignTransaction` | Available | Wallet-agnostic signing. |
| `useSignMessage` | `useFreighter().signMessage` | Partial | Freighter only. |
| `useSignTypedData` | — | Planned | No EIP-712 equivalent on Stellar. |
| `useVerifyMessage` | — | Planned | Verify by calling the contract that produced the signature. |
| `useVerifyTypedData` | — | Planned | No EIP-712 equivalent on Stellar. |
| `useWatchAsset` | — | Planned | Wallets manage their own asset lists. |

## Transactions and fees

| wagmi | stellar-hooks | Status | Notes |
|:---|:---|:---|:---|
| `useTransaction` | `useTransaction`, `useTransactionStatus` | Available | |
| `useTransactionReceipt` | `useTransactionStatus` | Available | Polls until the transaction is included. |
| `useWaitForTransactionReceipt` | `useTransactionStatus` | Available | |
| `useTransactionConfirmations` | `useTransactionStatus` | Partial | Reports finality, not a confirmation count. |
| `useTransactionCount` | `useSequenceNumber` | Available | |
| `useNonce` | `useSequenceNumber` | Available | Sequence numbers play the nonce role. |
| `usePrepareTransactionRequest` | `useTransactionPreview` | Partial | Decodes and summarizes an envelope; does not fill fees or sequence. |
| `useEstimateGas` | `useSorobanSimulate`, `useFeeStats` | Available | Soroban instructions via simulation, classic fees via fee stats. |
| `useEstimateFeesPerGas` | `useFeeStats` | Available | Min, mode and p90 fee per operation. |
| `useEstimateMaxPriorityFeePerGas` | `useFeeStats` | Partial | p90 is exposed; no priority-fee auction. |
| `useFeeHistory` | `useFeeStats` | Partial | Current fee stats only, no historical series. |
| `useGasPrice` | `useFeeStats` | Available | |
| `useTransactionHistory` | `useTransactionHistory` | Available | Paginated Horizon history for an account. |

## Ledgers, blocks and events

| wagmi | stellar-hooks | Status | Notes |
|:---|:---|:---|:---|
| `useBlockNumber` | `useLedgerInfo`, `useLedgerTime`, `useNetworkStatus` | Available | Latest closed ledger sequence. |
| `useBlock` | `useLedgerInfo` | Partial | Ledger header only, no transaction list. |
| `useBlocks` | — | Planned | |
| `useBlockTransactionCount` | — | Planned | |
| `useWatchBlockNumber` | `useHorizonStream`, `useNetworkStatus` | Partial | Polling or streaming, not a ledger-number subscription. |
| `useWatchBlocks` | `useHorizonStream` | Partial | Streams Horizon resources, not full ledgers. |
| `useWatchContractEvent` | `useContractEvents`, `useSorobanEvents` | Available | `useSorobanEvents` adds cursor pagination. |
| `useWatchPendingTransactions` | `useIncomingPaymentWatcher` | Partial | Payments only, not all pending transactions. |
| `useGetLogs` (viem action) | `useContractEvents`, `useSorobanEvents` | Available | Filter by contract and topic set. |

## Names and identity

| wagmi | stellar-hooks | Status | Notes |
|:---|:---|:---|:---|
| `useEnsName` | `useFederationLookup` | Partial | SEP-2 federation (`name*example.com`) instead of ENS. |
| `useEnsAddress` | `useFederationLookup` | Partial | Resolves federation addresses to account IDs. |
| `useEnsAvatar` | — | Planned | |
| `useEnsResolver` | — | Planned | |
| `useEnsText` | — | Planned | |

## What Stellar adds

Hooks with no wagmi counterpart, worth knowing about:

- **Auth and identity** — `useWebAuth` (SEP-10), `usePasskeyRegister`, `useFederationLookup`.
- **Anchors** — `useAnchorInfo` (SEP-1), `useKycStatus` (SEP-12), `useStellarToml`.
- **DEX** — `useOrderBook`, `useOffer`, `useTradeHistory`, `usePriceHistory`, `usePathPayment`.
- **Soroban tooling** — `useSorobanEvents`, `useSorobanEventFilter`, `useLedgerEntries`, `useWasmUpload`, `useContractDeploy`, `useVestingSchedule`.
- **Network health** — `useNetworkStatus`, `useEndpointHealth`, `useFeeStats`.
- **Code generation** — [`@stellar-hooks/codegen`](./codegen.md) generates typed hooks from a contract spec.

## Proposing a missing hook

If a "Planned" row blocks you, open an issue with the wagmi hook you need, the Stellar data source that would back it (Horizon, Soroban RPC, or a wallet API), and the return shape you expect. See [CONTRIBUTING.md](https://github.com/dark-princezz/stellar-hooks/blob/main/CONTRIBUTING.md) for the hook checklist.
