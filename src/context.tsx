/**
 * @file context.tsx
 * @description React Context and Provider for Stellar configuration with network switch race condition guards.
 * @package stellar-hooks
 * @license MIT
 */

import React, { createContext, useContext, useMemo, useState, useCallback, useEffect, useLayoutEffect, useRef, startTransition } from "react";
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
import { createLocalStorageAdapter } from "./utils/storageAdapter";
import type { StorageAdapter } from "./utils/storageAdapter";
import type { EndpointHealth } from "./utils/endpointSelection";
import { useEndpointSelector } from "./utils/useEndpointSelector";
import type { RpcHeaders } from "./utils/rpcHeaders";
import { headersFingerprint } from "./utils/rpcHeaders";
import { registerHookLogging } from "./utils/logger";
import { configureTracing, getTracingConfig } from "./utils/tracing";

// useLayoutEffect warns during server rendering, where effects never run anyway.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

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
 * Keep a referentially stable header config across renders. Static maps are
 * compared by content (values hashed), so `rpcHeaders={{ ... }}` inline does
 * not invalidate every hook on each render. Factories are compared by identity.
 */
function useStableHeaders(headers: RpcHeaders | undefined): RpcHeaders | undefined {
  const ref = useRef<{ key: string; value: RpcHeaders | undefined }>({ key: "", value: undefined });
  // Factories are already stable by identity (memoize them with useCallback).
  if (headers === undefined || typeof headers === "function") return headers;
  const key = headersFingerprint(headers);
  if (ref.current.value === undefined || ref.current.key !== key) {
    ref.current = { key, value: headers };
  }
  return ref.current.value;
}

/** Remove header config before persisting: credentials must never hit storage. */
function stripHeadersForStorage(config: CustomNetworkConfig): CustomNetworkConfig {
  const { rpcHeaders: _rpcHeaders, horizonHeaders: _horizonHeaders, ...rest } = config;
  void _rpcHeaders;
  void _horizonHeaders;
  return rest;
}

/**
 * Wrap your app (or the portion that needs Stellar) with this provider.
 */
export function StellarHooksProvider({
  config: configProp,
  network: initialNetwork = configProp?.network,
  horizonUrl: initialHorizonUrl = configProp?.horizonUrl,
  sorobanRpcUrl: initialSorobanRpcUrl = configProp?.sorobanRpcUrl,
  networkPassphrase: initialNetworkPassphrase = configProp?.networkPassphrase,
  horizonFallbackUrls: initialHorizonFallbackUrls = configProp?.horizonFallbackUrls,
  sorobanRpcFallbackUrls: initialSorobanRpcFallbackUrls = configProp?.sorobanRpcFallbackUrls,
  customConfig: initialCustomConfig = configProp?.customConfig,
  cacheAdapter = configProp?.cacheAdapter,
  middleware = configProp?.middleware,
  walletAdapters = configProp?.walletAdapters,
  storageAdapter: storageAdapterProp = configProp?.storageAdapter,
  horizonUrls = configProp?.horizonUrls ?? NO_URLS,
  sorobanRpcUrls = configProp?.sorobanRpcUrls ?? NO_URLS,
  endpointSelection = configProp?.endpointSelection,
  tracing = configProp?.tracing,
  rpcHeaders: rpcHeadersProp = configProp?.rpcHeaders,
  horizonHeaders: horizonHeadersProp = configProp?.horizonHeaders,
  logging = configProp?.logging,
  children,
}: StellarHooksProviderProps) {
  // A layout effect runs before the children's effects, so their first fetch is
  // already logged with this configuration.
  useIsomorphicLayoutEffect(
    () => (logging ? registerHookLogging(logging) : undefined),
    [logging],
  );

  if (tracing) configureTracing(tracing);

  useEffect(() => {
    if (!tracing) return;
    configureTracing(tracing);
    return () => {
      if (getTracingConfig()?.tracer === tracing.tracer) {
        configureTracing(undefined);
      }
    };
  }, [tracing]);

  const rpcHeaders = useStableHeaders(rpcHeadersProp ?? initialCustomConfig?.rpcHeaders);
  const horizonHeaders = useStableHeaders(horizonHeadersProp ?? initialCustomConfig?.horizonHeaders);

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
  const [customHorizonFallbackUrls, setCustomHorizonFallbackUrls] = useState<
    readonly string[] | undefined
  >(
    initialHorizonFallbackUrls ? [...initialHorizonFallbackUrls] :
    initialCustomConfig?.horizonFallbackUrls ? [...initialCustomConfig.horizonFallbackUrls] :
    undefined
  );
  const [customSorobanRpcFallbackUrls, setCustomSorobanRpcFallbackUrls] = useState<
    readonly string[] | undefined
  >(
    initialSorobanRpcFallbackUrls ? [...initialSorobanRpcFallbackUrls] :
    initialCustomConfig?.sorobanRpcFallbackUrls ? [...initialCustomConfig.sorobanRpcFallbackUrls] :
    undefined
  );

  const requestCache = useMemo(() => new Map<string, Promise<unknown>>(), []);
  const [networkEpoch, setNetworkEpoch] = useState(0);
  const [hookEntries, setHookEntries] = useState<HookActivitySnapshot[]>([]);

  // Restore persisted network selection from the storage adapter (supports both
  // synchronous localStorage and asynchronous AsyncStorage for React Native).
  // A layout effect, and no await for synchronous storage, so localStorage values
  // apply before the first paint.
  useIsomorphicLayoutEffect(() => {
    let cancelled = false;

    async function restorePersistedNetwork() {
      let savedNetwork = storage.getItem(NETWORK_STORAGE_KEY);
      if (savedNetwork instanceof Promise) savedNetwork = await savedNetwork;
      if (cancelled) return;
      if (savedNetwork) setNetwork(savedNetwork as StellarNetwork);

      let savedCustomConfig = storage.getItem(CUSTOM_CONFIG_STORAGE_KEY);
      if (savedCustomConfig instanceof Promise) savedCustomConfig = await savedCustomConfig;
      if (cancelled) return;
      if (savedCustomConfig) {
        try {
          const parsed = JSON.parse(savedCustomConfig) as CustomNetworkConfig;
          setCustomHorizonUrl(parsed.horizonUrl);
          setCustomSorobanRpcUrl(parsed.sorobanRpcUrl);
          setCustomPassphrase(parsed.networkPassphrase);
          if (parsed.horizonFallbackUrls) setCustomHorizonFallbackUrls(parsed.horizonFallbackUrls);
          if (parsed.sorobanRpcFallbackUrls) setCustomSorobanRpcFallbackUrls(parsed.sorobanRpcFallbackUrls);
        } catch { /* ignore invalid JSON */ }
      }
    }

    restorePersistedNetwork();
    return () => { cancelled = true; };
  }, [storage]);

  const switchNetwork = useCallback((newNetwork: StellarNetwork, newCustomConfig?: CustomNetworkConfig) => {
    storage.setItem(NETWORK_STORAGE_KEY, newNetwork);
    if (newNetwork === "custom" && newCustomConfig) {
      storage.setItem(CUSTOM_CONFIG_STORAGE_KEY, JSON.stringify(stripHeadersForStorage(newCustomConfig)));
    }

    startTransition(() => {
      setNetwork(newNetwork);
      setNetworkVersion((v) => v + 1); // Increment version to invalidate in-flight requests
      setNetworkEpoch((e) => e + 1); // Increment epoch to invalidate in-flight query hooks

      if (newNetwork === "custom" && newCustomConfig) {
        setCustomHorizonUrl(newCustomConfig.horizonUrl);
        setCustomSorobanRpcUrl(newCustomConfig.sorobanRpcUrl);
        setCustomPassphrase(newCustomConfig.networkPassphrase);
      }
    });
  }, [storage]);

  const baseConfig = useMemo<NetworkConfig>(() => {
    const presetConfig = network !== "custom" ? NETWORK_CONFIGS[network as keyof typeof NETWORK_CONFIGS] : undefined;
    // Only attach header keys when configured, so default configs stay unchanged.
    const headerConfig = {
      ...(rpcHeaders !== undefined ? { rpcHeaders } : {}),
      ...(horizonHeaders !== undefined ? { horizonHeaders } : {}),
    };

    if (network === "custom") {
      if (customHorizonUrl || customSorobanRpcUrl || customPassphrase) {
        return {
          network: "custom",
          horizonUrl: customHorizonUrl || "",
          ...(customHorizonFallbackUrls ? { horizonFallbackUrls: customHorizonFallbackUrls } : {}),
          sorobanRpcUrl: customSorobanRpcUrl || "",
          ...(customSorobanRpcFallbackUrls ? { sorobanRpcFallbackUrls: customSorobanRpcFallbackUrls } : {}),
          networkPassphrase: customPassphrase || "",
          ...headerConfig,
        };
      }
      return { ...NETWORK_CONFIGS.testnet, ...headerConfig };
    }

    const base = presetConfig || NETWORK_CONFIGS.testnet;
    return {
      ...base,
      horizonUrl: customHorizonUrl ?? base.horizonUrl,
      sorobanRpcUrl: customSorobanRpcUrl ?? base.sorobanRpcUrl,
      networkPassphrase: customPassphrase ?? base.networkPassphrase,
      ...headerConfig,
    };
  }, [network, customHorizonUrl, customSorobanRpcUrl, customPassphrase, rpcHeaders, horizonHeaders]);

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

      startTransition(() => {
        setHookEntries((previous) => {
          const filtered = previous.filter((item) => item.id !== id);
          return [snapshot, ...filtered].sort(
            (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
          );
        });
      });

      return id;
    },
    [],
  );

  const updateHookActivity = useCallback(
    (id: string, entry: Omit<HookActivityRegistration, "id">) => {
      startTransition(() => {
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
      });
    },
    [],
  );

  const unregisterHookActivity = useCallback((id: string) => {
    startTransition(() => {
      setHookEntries((previous) => previous.filter((entry) => entry.id !== id));
    });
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
  config,
  network = config?.network ?? "testnet",
  customConfig,
  rpcHeaders,
  horizonHeaders,
  horizonFallbackUrls,
  sorobanRpcFallbackUrls,
  cacheAdapter,
  middleware,
  walletAdapters,
  storageAdapter,
  horizonUrls,
  sorobanRpcUrls,
  endpointSelection,
  tracing,
  logging,
  children,
}: StellarProviderProps) {
  return (
    <StellarHooksProvider
      config={config}
      network={network}
      customConfig={customConfig}
      rpcHeaders={rpcHeaders}
      horizonHeaders={horizonHeaders}
      horizonFallbackUrls={horizonFallbackUrls}
      sorobanRpcFallbackUrls={sorobanRpcFallbackUrls}
      cacheAdapter={cacheAdapter}
      middleware={middleware}
      walletAdapters={walletAdapters}
      storageAdapter={storageAdapter}
      horizonUrls={horizonUrls}
      sorobanRpcUrls={sorobanRpcUrls}
      endpointSelection={endpointSelection}
      tracing={tracing}
      logging={logging}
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
