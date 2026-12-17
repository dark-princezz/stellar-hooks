/**
 * @file context.tsx
 * @description React Context and Provider for Stellar configuration with network switch race condition guards.
 * @package stellar-hooks
 * @license MIT
 */

import React, { createContext, useContext, useMemo, useState, useCallback, useEffect } from "react";
import type {
  HookActivitySnapshot,
  StellarContextValue,
  StellarProviderProps,
  StellarHooksProviderProps,
  StellarNetwork,
  CustomNetworkConfig,
  NetworkConfig,
} from "./types";
import { NETWORK_CONFIGS } from "./types";
import { emitDevToolsActivity } from "./devtools/devtoolsBridge";
import {
  createLocalStorageAdapter,
  resolveStorageItem,
} from "./utils/storageAdapter";
import type { StorageAdapter } from "./utils/storageAdapter";
import type { EndpointHealth } from "./utils/endpointSelection";
import { useEndpointSelector } from "./utils/useEndpointSelector";

const NETWORK_STORAGE_KEY = "stellar-hooks:network";
const CUSTOM_CONFIG_STORAGE_KEY = "stellar-hooks:custom-config";

interface StellarContextInternalValue extends StellarContextValue {
  switchNetwork: (newNetwork: StellarNetwork, newCustomConfig?: CustomNetworkConfig) => void;
  /** Monotonically increasing version counter incremented on every network switch to guard against race conditions */
  networkVersion: number;
}

interface HookActivityRegistration {
  id?: string;
  name: string;
  status: string;
  lastError: string | null;
}

interface StellarHookDebugContextValue {
  entries: HookActivitySnapshot[];
  register: (entry: HookActivityRegistration) => string;
  update: (id: string, entry: Omit<HookActivityRegistration, "id">) => void;
  unregister: (id: string) => void;
}

const StellarContext = createContext<StellarContextInternalValue | null>(null);
const StellarHookDebugContext = createContext<StellarHookDebugContextValue | null>(
  null,
);
let hookActivityCounter = 0;

export interface EndpointStatus {
  /** The endpoint in use. */
  url: string;
  /** Latest check of every candidate, best first. Empty until the first check completes. */
  endpoints: EndpointHealth[];
}

export interface EndpointHealthContextValue {
  horizon: EndpointStatus;
  sorobanRpc: EndpointStatus;
  /** Check all candidates now, for example after a request failed. */
  recheck: () => Promise<void>;
}

/** Kept apart from StellarContext, so routine checks do not re-render every hook. */
export const EndpointHealthContext = createContext<EndpointHealthContextValue | null>(null);

const NO_URLS: readonly string[] = [];

/**
 * Wrap your app (or the portion that needs Stellar) with this provider.
 */
export function StellarHooksProvider({
  network: initialNetwork,
  horizonUrl: initialHorizonUrl,
  sorobanRpcUrl: initialSorobanRpcUrl,
  networkPassphrase: initialNetworkPassphrase,
  customConfig: initialCustomConfig,
  cacheAdapter,
  middleware,
  walletAdapters,
  storageAdapter: storageAdapterProp,
  horizonUrls = NO_URLS,
  sorobanRpcUrls = NO_URLS,
  endpointSelection,
  children,
}: StellarHooksProviderProps) {
  // Use the provided storage adapter, falling back to the default localStorage adapter.
  const storage: StorageAdapter = useMemo(
    () => storageAdapterProp ?? createLocalStorageAdapter(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const defaultNetwork = initialNetwork ||
    (initialHorizonUrl || initialSorobanRpcUrl || initialNetworkPassphrase || initialCustomConfig ? "custom" : "testnet");
  const [network, setNetwork] = useState<StellarNetwork>(defaultNetwork);
  
  // Monotonically increasing version counter for network switch race condition protection
  const [networkVersion, setNetworkVersion] = useState<number>(0);
  
  const [customHorizonUrl, setCustomHorizonUrl] = useState<string | undefined>(
    initialHorizonUrl || initialCustomConfig?.horizonUrl
  );
  const [customSorobanRpcUrl, setCustomSorobanRpcUrl] = useState<string | undefined>(
    initialSorobanRpcUrl || initialCustomConfig?.sorobanRpcUrl
  );
  const [customPassphrase, setCustomPassphrase] = useState<string | undefined>(
    initialNetworkPassphrase || initialCustomConfig?.networkPassphrase
  );

  const requestCache = useMemo(() => new Map<string, Promise<unknown>>(), []);
  const [networkEpoch, setNetworkEpoch] = useState(0);
  const [hookEntries, setHookEntries] = useState<HookActivitySnapshot[]>([]);

  // Restore persisted network selection from the storage adapter (supports both
  // synchronous localStorage and asynchronous AsyncStorage for React Native).
  useEffect(() => {
    let cancelled = false;

    async function restorePersistedNetwork() {
      const savedNetwork = await resolveStorageItem(storage, NETWORK_STORAGE_KEY);
      if (cancelled) return;
      if (savedNetwork) setNetwork(savedNetwork as StellarNetwork);

      const savedCustomConfig = await resolveStorageItem(storage, CUSTOM_CONFIG_STORAGE_KEY);
      if (cancelled) return;
      if (savedCustomConfig) {
        try {
          const parsed = JSON.parse(savedCustomConfig) as CustomNetworkConfig;
          setCustomHorizonUrl(parsed.horizonUrl);
          setCustomSorobanRpcUrl(parsed.sorobanRpcUrl);
          setCustomPassphrase(parsed.networkPassphrase);
        } catch { /* ignore invalid JSON */ }
      }
    }

    restorePersistedNetwork();
    return () => { cancelled = true; };
  }, [storage]);

  const switchNetwork = useCallback((newNetwork: StellarNetwork, newCustomConfig?: CustomNetworkConfig) => {
    setNetwork(newNetwork);
    setNetworkVersion((v) => v + 1); // Increment version to invalidate in-flight requests
    setNetworkEpoch((e) => e + 1); // Increment epoch to invalidate in-flight query hooks
    storage.setItem(NETWORK_STORAGE_KEY, newNetwork);

    if (newNetwork === "custom" && newCustomConfig) {
      setCustomHorizonUrl(newCustomConfig.horizonUrl);
      setCustomSorobanRpcUrl(newCustomConfig.sorobanRpcUrl);
      setCustomPassphrase(newCustomConfig.networkPassphrase);
      storage.setItem(CUSTOM_CONFIG_STORAGE_KEY, JSON.stringify(newCustomConfig));
    }
  }, [storage]);

  const baseConfig = useMemo<NetworkConfig>(() => {
    const presetConfig = network !== "custom" ? NETWORK_CONFIGS[network as keyof typeof NETWORK_CONFIGS] : undefined;

    if (network === "custom") {
      if (customHorizonUrl || customSorobanRpcUrl || customPassphrase) {
        return {
          network: "custom",
          horizonUrl: customHorizonUrl || "",
          sorobanRpcUrl: customSorobanRpcUrl || "",
          networkPassphrase: customPassphrase || "",
        };
      }
      return NETWORK_CONFIGS.testnet;
    }

    const base = presetConfig || NETWORK_CONFIGS.testnet;
    return {
      ...base,
      horizonUrl: customHorizonUrl ?? base.horizonUrl,
      sorobanRpcUrl: customSorobanRpcUrl ?? base.sorobanRpcUrl,
      networkPassphrase: customPassphrase ?? base.networkPassphrase,
    };
  }, [network, customHorizonUrl, customSorobanRpcUrl, customPassphrase]);

  // The candidate lists belong to the network the provider was configured with.
  const usesConfiguredNetwork = network === defaultNetwork;
  const horizon = useEndpointSelector(
    "horizon",
    baseConfig.horizonUrl,
    usesConfiguredNetwork ? horizonUrls : NO_URLS,
    baseConfig.networkPassphrase,
    endpointSelection,
  );
  const sorobanRpc = useEndpointSelector(
    "sorobanRpc",
    baseConfig.sorobanRpcUrl,
    usesConfiguredNetwork ? sorobanRpcUrls : NO_URLS,
    baseConfig.networkPassphrase,
    endpointSelection,
  );
  const config = useMemo<NetworkConfig>(
    () => ({ ...baseConfig, horizonUrl: horizon.url, sorobanRpcUrl: sorobanRpc.url }),
    [baseConfig, horizon.url, sorobanRpc.url],
  );

  const recheckHorizon = horizon.recheck;
  const recheckSorobanRpc = sorobanRpc.recheck;
  const endpointHealth = useMemo<EndpointHealthContextValue>(
    () => ({
      horizon: { url: horizon.url, endpoints: horizon.endpoints },
      sorobanRpc: { url: sorobanRpc.url, endpoints: sorobanRpc.endpoints },
      recheck: async () => {
        await Promise.all([recheckHorizon(), recheckSorobanRpc()]);
      },
    }),
    [
      horizon.url,
      horizon.endpoints,
      sorobanRpc.url,
      sorobanRpc.endpoints,
      recheckHorizon,
      recheckSorobanRpc,
    ],
  );

  const value = useMemo<StellarContextInternalValue>(
    () => ({
      config,
      network,
      switchNetwork,
      networkVersion,
      networkEpoch,
      requestCache,
      cacheAdapter,
      middleware,
      walletAdapters,
    }),
    [config, network, switchNetwork, networkVersion, networkEpoch, requestCache, cacheAdapter, middleware, walletAdapters]
  );

  const registerHookActivity = useCallback(
    (entry: HookActivityRegistration) => {
      const id = entry.id ?? `hook-${++hookActivityCounter}`;
      const snapshot: HookActivitySnapshot = {
        id,
        name: entry.name,
        status: entry.status,
        lastError: entry.lastError,
        updatedAt: new Date(),
      };

      setHookEntries((previous) => {
        const filtered = previous.filter((item) => item.id !== id);
        return [snapshot, ...filtered].sort(
          (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
        );
      });

      return id;
    },
    [],
  );

  const updateHookActivity = useCallback(
    (id: string, entry: Omit<HookActivityRegistration, "id">) => {
      setHookEntries((previous) => {
        const nextEntry: HookActivitySnapshot = {
          id,
          name: entry.name,
          status: entry.status,
          lastError: entry.lastError,
          updatedAt: new Date(),
        };

        const filtered = previous.filter((item) => item.id !== id);
        return [nextEntry, ...filtered].sort(
          (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
        );
      });
    },
    [],
  );

  const unregisterHookActivity = useCallback((id: string) => {
    setHookEntries((previous) => previous.filter((entry) => entry.id !== id));
  }, []);

  useEffect(() => {
    emitDevToolsActivity(hookEntries);
  }, [hookEntries]);

  const debugValue = useMemo<StellarHookDebugContextValue>(
    () => ({
      entries: hookEntries,
      register: registerHookActivity,
      update: updateHookActivity,
      unregister: unregisterHookActivity,
    }),
    [hookEntries, registerHookActivity, unregisterHookActivity, updateHookActivity],
  );

  return (
    <StellarContext.Provider value={value}>
      <EndpointHealthContext.Provider value={endpointHealth}>
        <StellarHookDebugContext.Provider value={debugValue}>
          {children}
        </StellarHookDebugContext.Provider>
      </EndpointHealthContext.Provider>
    </StellarContext.Provider>
  );
}

export function StellarProvider({
  network = "testnet",
  customConfig,
  cacheAdapter,
  middleware,
  walletAdapters,
  storageAdapter,
  horizonUrls,
  sorobanRpcUrls,
  endpointSelection,
  children,
}: StellarProviderProps) {
  return (
    <StellarHooksProvider
      network={network}
      customConfig={customConfig}
      cacheAdapter={cacheAdapter}
      middleware={middleware}
      walletAdapters={walletAdapters}
      storageAdapter={storageAdapter}
      horizonUrls={horizonUrls}
      sorobanRpcUrls={sorobanRpcUrls}
      endpointSelection={endpointSelection}
    >
      {children}
    </StellarHooksProvider>
  );
}

export function useOptionalStellarContext(): StellarContextInternalValue | null {
  return useContext(StellarContext);
}

export function useOptionalStellarHookDebugContext(): StellarHookDebugContextValue | null {
  return useContext(StellarHookDebugContext);
}

export function useStellarContext(): StellarContextInternalValue {
  const ctx = useContext(StellarContext);
  if (!ctx) {
    throw new Error(
      "[stellar-hooks] useStellarContext must be used inside <StellarProvider>."
    );
  }
  return ctx;
}
