export type {
  BuiltinWalletId,
  WalletId,
  WalletAdapter,
  WalletMeta,
  WalletInfo,
  WalletAdapterPlugin,
  CustomWalletAdapterInput,
  // Strict-null disconnected-state types (issue #832)
  WalletConnectionState,
  ConnectedWalletState,
  DisconnectedWalletState,
} from "./types";
export { defineWalletAdapter, defineWalletPlugin } from "./types";
export {
  registerWalletAdapter,
  unregisterWalletAdapter,
  getRegisteredWalletAdapters,
  clearWalletAdapterRegistry,
  resolveWalletAdapter,
} from "./registry";
export { createFreighterAdapter, isFreighterInstalled } from "./freighter";
export { createLobstrAdapter } from "./lobstr";
export { createLobstrWalletConnectAdapter } from "./lobstr-walletconnect";
export { createXBullAdapter, isXBullInstalled } from "./xbull";
export { createXBullWalletConnectAdapter } from "./xbull-walletconnect";
export { createAlbedoAdapter, isAlbedoInstalled } from "./albedo";
export { createRabetAdapter } from "./rabet";
export { createLedgerAdapter } from "./ledger";
export {
  supportsTransactionSigning,
  supportsMessageSigning,
  supportsAuthEntrySigning,
  getWalletsWithCapability,
} from "./capabilities";

// Deep-link / mobile wallet adapter (#839)
export {
  createDeepLinkWalletAdapter,
  buildSep7TxUri,
  buildSep7PayUri,
} from "./deepLink";
export type { DeepLinkWalletConfig } from "./deepLink";

import type { WalletAdapter, CustomWalletAdapterInput } from "./types";
import { getRegisteredWalletAdapters, resolveWalletAdapter } from "./registry";
import { createFreighterAdapter } from "./freighter";
import { createLobstrAdapter } from "./lobstr";
import { createXBullAdapter } from "./xbull";
import { createAlbedoAdapter } from "./albedo";
import { createRabetAdapter } from "./rabet";
import { createLedgerAdapter } from "./ledger";

export function createAllAdapters(customAdapters?: CustomWalletAdapterInput[]): WalletAdapter[] {
  const builtIn: WalletAdapter[] = [
    createFreighterAdapter(),
    createLobstrAdapter(),
    createXBullAdapter(),
    createAlbedoAdapter(),
    createRabetAdapter(),
    createLedgerAdapter(),
  ];

  const registered = getRegisteredWalletAdapters();
  const additional = (customAdapters ?? []).map(resolveWalletAdapter);

  // Merge built-in, registered, and extra adapters, deduplicating by ID (later entries override earlier)
  const adapterMap = new Map<string, WalletAdapter>();
  for (const a of builtIn) {
    adapterMap.set(a.id, a);
  }
  for (const a of registered) {
    adapterMap.set(a.id, a);
  }
  for (const a of additional) {
    adapterMap.set(a.id, a);
  }

  return Array.from(adapterMap.values());
}

