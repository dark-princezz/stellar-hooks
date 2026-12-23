/**
 * @file NetworkClientProvider.tsx
 * @description Provider that scopes a subtree to a single {@link NetworkClient}.
 *   Nest multiple providers with different clients to display data from
 *   several Stellar networks (e.g. testnet and mainnet) side by side.
 * @package stellar-hooks
 * @license MIT
 */

import React, { createContext, useContext } from "react";
import { StellarHooksProvider } from "../context";
import type { NetworkClient, NetworkClientProviderProps } from "../types";

// ─── Context ──────────────────────────────────────────────────────────────────

/**
 * React context that holds the active {@link NetworkClient}.
 * Consumer: {@link useNetworkClient}.
 *
 * @internal  Direct access to this context is not part of the public API.
 *   Use `useNetworkClient()` instead.
 */
export const NetworkClientContext = createContext<NetworkClient | null>(null);

// ─── Provider ─────────────────────────────────────────────────────────────────

/**
 * Scope a component subtree to a specific Stellar network.
 *
 * Every hook inside the subtree (e.g. `useStellarAccount`, `useStellarBalance`,
 * `useTransaction`) automatically uses the network described by `client`.
 * Nest two or more providers with different clients to show data from multiple
 * networks side by side.
 *
 * @example
 * ```tsx
 * const mainnet = createNetworkClient({ network: "mainnet" });
 * const testnet = createNetworkClient({ network: "testnet" });
 *
 * function App() {
 *   return (
 *     <>
 *       <NetworkClientProvider client={mainnet}>
 *         <MainnetBalanceCard address={MAINNET_ADDRESS} />
 *       </NetworkClientProvider>
 *
 *       <NetworkClientProvider client={testnet}>
 *         <TestnetBalanceCard address={TESTNET_ADDRESS} />
 *       </NetworkClientProvider>
 *     </>
 *   );
 * }
 * ```
 *
 * @example
 * ```tsx
 * // Custom network
 * const staging = createNetworkClient({
 *   network: "custom",
 *   customConfig: {
 *     network: "custom",
 *     horizonUrl: "https://horizon.staging.example.com",
 *     sorobanRpcUrl: "https://rpc.staging.example.com",
 *     networkPassphrase: "Staging Network ; 2024",
 *   },
 * });
 *
 * <NetworkClientProvider client={staging}>
 *   <StagingDashboard />
 * </NetworkClientProvider>
 * ```
 */
export function NetworkClientProvider({
  client,
  children,
}: NetworkClientProviderProps) {
  return (
    <NetworkClientContext.Provider value={client}>
      <StellarHooksProvider config={client.config}>
        {children}
      </StellarHooksProvider>
    </NetworkClientContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Read the active {@link NetworkClient} from the nearest
 * `<NetworkClientProvider>`.
 *
 * Returns `null` when called outside a `<NetworkClientProvider>`.  Most
 * hooks in `stellar-hooks` use the `StellarContext` directly (which is set up
 * by `<NetworkClientProvider>` through `<StellarHooksProvider>`), so you only
 * need this hook when you want to inspect the client object itself — for
 * example, to read `clientKey` or `config` without calling `useNetworkConfig`.
 *
 * @throws Never — returns `null` when no provider is in scope.
 *
 * @example
 * ```tsx
 * function NetworkBadge() {
 *   const client = useNetworkClient();
 *   if (!client) return null;
 *   return <span>{client.network}</span>;
 * }
 * ```
 */
export function useNetworkClient(): NetworkClient | null {
  return useContext(NetworkClientContext);
}
