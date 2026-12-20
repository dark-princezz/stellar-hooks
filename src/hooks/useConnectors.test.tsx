import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WalletAdapter } from "../wallets/types";
import { StellarProvider } from "../context";
import { useConnectors } from "./useConnectors";

function makeAdapter(
  id: string,
  options: { installed?: boolean; connect?: () => Promise<string | null> } = {},
): WalletAdapter {
  return {
    id,
    name: `${id} wallet`,
    meta: {
      name: `${id} wallet`,
      description: "test wallet",
      iconUrl: "https://example.com/icon.svg",
      installUrl: "https://example.com/install",
      supportsSignMessage: true,
      supportsSignAuthEntry: false,
    },
    isInstalled: () => options.installed ?? false,
    connect: options.connect ?? (async () => null),
    disconnect: () => {},
    signTransaction: async (xdr) => xdr,
  };
}

describe("useConnectors", () => {
  it("lists built-in and custom connectors with installation state", () => {
    const { result } = renderHook(() =>
      useConnectors({
        adapters: [makeAdapter("custom-installed", { installed: true }), makeAdapter("custom-missing")],
      }),
    );

    const installed = result.current.connectors.find((c) => c.id === "custom-installed");
    const missing = result.current.connectors.find((c) => c.id === "custom-missing");

    expect(installed).toMatchObject({ isInstalled: true, isReady: true });
    expect(missing).toMatchObject({ isInstalled: false, isReady: false });
    expect(result.current.connectors.map((c) => c.id)).toEqual(
      expect.arrayContaining(["freighter", "custom-installed", "custom-missing"]),
    );
    expect(result.current.isDetecting).toBe(false);
  });

  it("filters installed connectors and keeps them out of the missing list", () => {
    const { result } = renderHook(() =>
      useConnectors({
        adapters: [makeAdapter("custom-installed", { installed: true }), makeAdapter("custom-missing")],
      }),
    );

    expect(result.current.installedConnectors.map((c) => c.id)).toContain("custom-installed");
    expect(result.current.installedConnectors.map((c) => c.id)).not.toContain("custom-missing");
  });

  it("re-detects installations when refresh is called", () => {
    let installed = false;
    const adapter = makeAdapter("toggle", { installed: false });
    adapter.isInstalled = () => installed;

    const { result } = renderHook(() => useConnectors({ adapters: [adapter] }));
    expect(result.current.connectors.find((c) => c.id === "toggle")?.isInstalled).toBe(false);

    installed = true;
    act(() => result.current.refresh());

    expect(result.current.connectors.find((c) => c.id === "toggle")?.isInstalled).toBe(true);
  });

  it("delegates connect to the adapter", async () => {
    const connect = vi.fn(async () => "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF");
    const { result } = renderHook(() =>
      useConnectors({ adapters: [makeAdapter("connector", { installed: true, connect })] }),
    );

    const connector = result.current.connectors.find((c) => c.id === "connector");
    await act(async () => {
      await expect(connector?.connect()).resolves.toBe("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF");
    });
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("includes adapters registered on the provider", () => {
    const { result } = renderHook(() => useConnectors(), {
      wrapper: ({ children }) => (
        <StellarProvider walletAdapters={[makeAdapter("provider-wallet", { installed: true })]}>
          {children}
        </StellarProvider>
      ),
    });

    expect(result.current.connectors.find((c) => c.id === "provider-wallet")?.isInstalled).toBe(true);
  });

  it("treats a throwing isInstalled as not installed", () => {
    const adapter = makeAdapter("broken");
    adapter.isInstalled = () => {
      throw new Error("boom");
    };

    const { result } = renderHook(() => useConnectors({ adapters: [adapter] }));
    expect(result.current.connectors.find((c) => c.id === "broken")?.isInstalled).toBe(false);
  });
});
