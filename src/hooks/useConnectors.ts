/**
 * @file useConnectors.ts
 * @description List the wallet connectors available to an app and whether each
 *   one is installed and ready, for building custom wallet pickers.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  CustomWalletAdapterInput,
  WalletAdapter,
  WalletId,
  WalletMeta,
} from "../wallets/types";
import { createAllAdapters } from "../wallets";
import { useOptionalStellarContext } from "../context";

/** A wallet connector as exposed by {@link useConnectors}. */
export interface StellarConnector {
  /** Stable wallet identifier, for example `"freighter"`. */
  id: WalletId;
  /** Human-readable wallet name. */
  name: string;
  /** Display metadata for rendering picker UIs. */
  meta: WalletMeta;
  /** The adapter that performs the connection. */
  adapter: WalletAdapter;
  /** Whether the wallet extension or app is present in this environment. */
  isInstalled: boolean;
  /**
   * Whether the connector can accept a connection right now: installed and
   * running in a browser environment. `false` during server rendering.
   */
  isReady: boolean;
  /** Connect using this connector. Resolves to `null` if the user declines. */
  connect: () => Promise<string | null>;
}

export interface UseConnectorsOptions {
  /** Extra adapters or plugins merged with the built-ins and provider registrations. */
  adapters?: CustomWalletAdapterInput[];
}

export interface UseConnectorsReturn {
  /** Every known connector, installed or not. */
  connectors: StellarConnector[];
  /** Only the connectors whose wallet is installed, ready to connect. */
  installedConnectors: StellarConnector[];
  /** `true` until the first installation check completes. */
  isDetecting: boolean;
  /** Re-run installation detection, for example after the user installs an extension. */
  refresh: () => void;
}

function detectInstalled(adapter: WalletAdapter): boolean {
  try {
    return adapter.isInstalled();
  } catch {
    return false;
  }
}

/**
 * Lists wallet connectors and their installation state.
 *
 * Use it to build a custom picker; pair it with {@link useWallet} (or the
 * connector's `connect`) to complete the connection.
 *
 * @example
 * ```tsx
 * const { connectors, isDetecting, refresh } = useConnectors();
 *
 * if (isDetecting) return <Spinner />;
 *
 * return (
 *   <>
 *     {connectors.map((connector) => (
 *       <button key={connector.id} disabled={!connector.isReady} onClick={connector.connect}>
 *         <img src={connector.meta.iconUrl} alt="" width={20} />
 *         {connector.name}
 *         {!connector.isInstalled && " (install)"}
 *       </button>
 *     ))}
 *     <button onClick={refresh}>Refresh</button>
 *   </>
 * );
 * ```
 */
export function useConnectors(options?: UseConnectorsOptions): UseConnectorsReturn {
  const stellarContext = useOptionalStellarContext();
  const contextAdapters = stellarContext?.walletAdapters;
  const optionAdapters = options?.adapters;

  const adapters = useMemo<WalletAdapter[]>(
    () => createAllAdapters([...(contextAdapters ?? []), ...(optionAdapters ?? [])]),
    [contextAdapters, optionAdapters],
  );

  const [installedIds, setInstalledIds] = useState<ReadonlySet<WalletId>>(() => new Set());
  const [isDetecting, setIsDetecting] = useState(true);

  const refresh = useCallback(() => {
    const next = new Set(adapters.filter(detectInstalled).map((adapter) => adapter.id));
    setIsDetecting(false);
    setInstalledIds((previous) => {
      const unchanged =
        previous.size === next.size && [...next].every((id) => previous.has(id));
      return unchanged ? previous : next;
    });
  }, [adapters]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const connectors = useMemo<StellarConnector[]>(
    () =>
      adapters.map((adapter) => {
        const isInstalled = installedIds.has(adapter.id);
        return {
          id: adapter.id,
          name: adapter.name,
          meta: adapter.meta,
          adapter,
          isInstalled,
          isReady: isInstalled && typeof window !== "undefined",
          connect: () => adapter.connect(),
        };
      }),
    [adapters, installedIds],
  );

  const installedConnectors = useMemo(
    () => connectors.filter((connector) => connector.isInstalled),
    [connectors],
  );

  return { connectors, installedConnectors, isDetecting, refresh };
}
