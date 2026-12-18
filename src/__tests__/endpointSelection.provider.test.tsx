import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { StellarProvider, useStellarContext } from "../context";
import { useEndpointHealth } from "../hooks/useEndpointHealth";
import { createNullStorageAdapter } from "../utils/storageAdapter";
import { NETWORK_CONFIGS, type StellarProviderProps } from "../types";

const { horizonUrl: MAIN, networkPassphrase } = NETWORK_CONFIGS.testnet;
const BACKUP = "https://backup.example";

/** Simulated endpoints: response delay in ms, or null when down. */
let horizon: Record<string, { delay: number | null; ledger?: number }>;
const fetchMock = vi.fn();

const wrapper =
  (props: Partial<StellarProviderProps>) =>
  ({ children }: { children: React.ReactNode }) => (
    <StellarProvider storageAdapter={createNullStorageAdapter()} {...props}>
      {children}
    </StellarProvider>
  );

const setup = (props: Partial<StellarProviderProps> = {}) =>
  renderHook(() => ({ ...useStellarContext(), health: useEndpointHealth() }), {
    // An inline array on every render must not restart the checks.
    wrapper: wrapper({ horizonUrls: [BACKUP], ...props }),
  });

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  // Latency is measured with performance.now(), which is not faked by default.
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  horizon = { [MAIN]: { delay: 300 }, [BACKUP]: { delay: 20 } };
  fetchMock.mockImplementation(async (url: string) => {
    const { delay, ledger = 1000 } = horizon[url]!;
    if (delay === null) throw new TypeError("Failed to fetch");
    await new Promise((resolve) => setTimeout(resolve, delay));
    return new Response(
      JSON.stringify({ history_latest_ledger: ledger, network_passphrase: networkPassphrase }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("provider endpoint selection", () => {
  it("makes no checks without extra endpoints", async () => {
    const { result } = setup({ horizonUrls: undefined });
    await advance(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.config).toEqual(NETWORK_CONFIGS.testnet);
  });

  it("starts on the main endpoint, then moves to the fastest", async () => {
    const { result } = setup();
    expect(result.current.config.horizonUrl).toBe(MAIN);

    await advance(300);

    expect(result.current.config.horizonUrl).toBe(BACKUP);
    expect(result.current.config.sorobanRpcUrl).toBe(NETWORK_CONFIGS.testnet.sorobanRpcUrl);
    expect(result.current.health.horizon.endpoints.map((e) => e.url)).toEqual([BACKUP, MAIN]);
  });

  it("fails over when the endpoint in use goes down, and back when it recovers", async () => {
    const { result } = setup();
    await advance(300);

    horizon[BACKUP] = { delay: null };
    await advance(30_300);
    expect(result.current.config.horizonUrl).toBe(MAIN);

    horizon[BACKUP] = { delay: 20 };
    await advance(30_300);
    expect(result.current.config.horizonUrl).toBe(BACKUP);
  });

  it("fails over when the endpoint in use stalls", async () => {
    const { result } = setup();
    await advance(300);

    horizon[MAIN] = { delay: 300, ledger: 1100 };
    await advance(30_300);

    expect(result.current.config.horizonUrl).toBe(MAIN);
  });

  it("keeps the endpoint when every check fails", async () => {
    const { result } = setup();
    await advance(300);

    horizon = { [MAIN]: { delay: null }, [BACKUP]: { delay: null } };
    await advance(30_300);

    expect(result.current.config.horizonUrl).toBe(BACKUP);
    expect(result.current.health.horizon.endpoints.every((e) => !e.healthy)).toBe(true);
  });

  it("checks on demand, sharing a check that is already running", async () => {
    const { result } = setup({ endpointSelection: { checkInterval: 0 } });
    await advance(300);
    fetchMock.mockClear();
    horizon[BACKUP] = { delay: null };

    act(() => {
      void result.current.health.recheck();
      void result.current.health.recheck();
    });
    await advance(300);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.config.horizonUrl).toBe(MAIN);
  });

  it("does not use the extra endpoints after switching network", async () => {
    const { result } = setup();
    await advance(300);

    act(() => result.current.switchNetwork("mainnet"));
    await advance(60_000);

    expect(result.current.config).toEqual(NETWORK_CONFIGS.mainnet);
  });

  it("stops checking after unmount", async () => {
    const { unmount } = setup();
    await advance(300);
    unmount();
    fetchMock.mockClear();
    await advance(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
