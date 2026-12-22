/**
 * @file multiNetworkClient.test.tsx
 * @description Tests for multi-network client support (issue #1434).
 *   Verifies that clients for several networks can coexist so an app can
 *   show testnet and mainnet data side by side.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import React from "react";

import { createNetworkClient, StellarConfigError } from "../utils/createNetworkClient";
import { NetworkClientProvider, useNetworkClient } from "../providers/NetworkClientProvider";
import { useStellarContext } from "../context";
import { NETWORK_CONFIGS } from "../types";

// ─── createNetworkClient ──────────────────────────────────────────────────────

describe("createNetworkClient", () => {
  it("creates a client with the correct network for a preset", () => {
    const client = createNetworkClient({ network: "mainnet" });
    expect(client.network).toBe("mainnet");
    expect(client.config.network).toBe("mainnet");
  });

  it("assigns a unique clientKey to each client", () => {
    const a = createNetworkClient({ network: "testnet" });
    const b = createNetworkClient({ network: "testnet" });
    expect(a.clientKey).not.toBe(b.clientKey);
  });

  it("clientKey includes the network name", () => {
    const client = createNetworkClient({ network: "mainnet" });
    expect(client.clientKey).toContain("mainnet");
  });

  it("freezes the returned object so it is immutable", () => {
    const client = createNetworkClient({ network: "testnet" });
    expect(Object.isFrozen(client)).toBe(true);
  });

  it("defaults to testnet when no network is specified", () => {
    const client = createNetworkClient();
    expect(client.network).toBe("testnet");
  });

  it("creates a custom-network client when customConfig is provided", () => {
    const client = createNetworkClient({
      network: "custom",
      customConfig: {
        network: "custom",
        horizonUrl: "https://horizon.example.com",
        sorobanRpcUrl: "https://rpc.example.com",
        networkPassphrase: "Example Network ; 2024",
      },
    });
    expect(client.network).toBe("custom");
    expect(client.config.customConfig?.horizonUrl).toBe("https://horizon.example.com");
  });

  it("throws StellarConfigError for a custom network missing required fields", () => {
    expect(() =>
      createNetworkClient({
        network: "custom",
        customConfig: {
          network: "custom",
          horizonUrl: "https://horizon.example.com",
          // sorobanRpcUrl and networkPassphrase intentionally omitted
        } as never,
      }),
    ).toThrow(StellarConfigError);
  });

  it("throws StellarConfigError for an invalid top-level horizonUrl", () => {
    expect(() =>
      createNetworkClient({
        network: "custom",
        horizonUrl: "not-a-url",
        sorobanRpcUrl: "https://rpc.example.com",
        networkPassphrase: "Test",
      }),
    ).toThrow(StellarConfigError);
  });
});

// ─── NetworkClientProvider ────────────────────────────────────────────────────

describe("NetworkClientProvider", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("exposes the correct network config to useStellarContext inside the subtree", () => {
    const client = createNetworkClient({ network: "mainnet" });

    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={client}>{children}</NetworkClientProvider>
      ),
    });

    expect(result.current.network).toBe("mainnet");
    expect(result.current.config.horizonUrl).toBe(NETWORK_CONFIGS.mainnet.horizonUrl);
    expect(result.current.config.sorobanRpcUrl).toBe(NETWORK_CONFIGS.mainnet.sorobanRpcUrl);
    expect(result.current.config.networkPassphrase).toBe(NETWORK_CONFIGS.mainnet.networkPassphrase);
  });

  it("exposes testnet config when the client is configured for testnet", () => {
    const client = createNetworkClient({ network: "testnet" });

    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={client}>{children}</NetworkClientProvider>
      ),
    });

    expect(result.current.network).toBe("testnet");
    expect(result.current.config.horizonUrl).toBe(NETWORK_CONFIGS.testnet.horizonUrl);
  });

  it("exposes futurenet config when the client is configured for futurenet", () => {
    const client = createNetworkClient({ network: "futurenet" });

    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={client}>{children}</NetworkClientProvider>
      ),
    });

    expect(result.current.network).toBe("futurenet");
    expect(result.current.config.horizonUrl).toBe(NETWORK_CONFIGS.futurenet.horizonUrl);
  });

  it("exposes a custom-network config when the client is configured as custom", () => {
    const client = createNetworkClient({
      network: "custom",
      customConfig: {
        network: "custom",
        horizonUrl: "https://horizon.staging.example.com",
        sorobanRpcUrl: "https://rpc.staging.example.com",
        networkPassphrase: "Staging Network ; 2024",
      },
    });

    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={client}>{children}</NetworkClientProvider>
      ),
    });

    expect(result.current.network).toBe("custom");
    expect(result.current.config.horizonUrl).toBe("https://horizon.staging.example.com");
    expect(result.current.config.sorobanRpcUrl).toBe("https://rpc.staging.example.com");
    expect(result.current.config.networkPassphrase).toBe("Staging Network ; 2024");
  });
});

// ─── useNetworkClient ─────────────────────────────────────────────────────────

describe("useNetworkClient", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("returns null when called outside a NetworkClientProvider", () => {
    const { result } = renderHook(() => useNetworkClient());
    expect(result.current).toBeNull();
  });

  it("returns the client object when called inside a NetworkClientProvider", () => {
    const client = createNetworkClient({ network: "mainnet" });

    const { result } = renderHook(() => useNetworkClient(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={client}>{children}</NetworkClientProvider>
      ),
    });

    expect(result.current).not.toBeNull();
    expect(result.current?.clientKey).toBe(client.clientKey);
    expect(result.current?.network).toBe("mainnet");
  });

  it("returns the nearest client when providers are nested", () => {
    const outer = createNetworkClient({ network: "mainnet" });
    const inner = createNetworkClient({ network: "testnet" });

    const { result } = renderHook(() => useNetworkClient(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={outer}>
          <NetworkClientProvider client={inner}>{children}</NetworkClientProvider>
        </NetworkClientProvider>
      ),
    });

    // The inner (nearest) client wins.
    expect(result.current?.network).toBe("testnet");
    expect(result.current?.clientKey).toBe(inner.clientKey);
  });
});

// ─── Coexistence: two separate subtrees with different networks ───────────────

describe("multi-network coexistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("two sibling NetworkClientProviders expose independent network configs", () => {
    const mainnetClient = createNetworkClient({ network: "mainnet" });
    const testnetClient = createNetworkClient({ network: "testnet" });

    const { result: mainnetResult } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={mainnetClient}>
          {children}
        </NetworkClientProvider>
      ),
    });

    const { result: testnetResult } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <NetworkClientProvider client={testnetClient}>
          {children}
        </NetworkClientProvider>
      ),
    });

    expect(mainnetResult.current.network).toBe("mainnet");
    expect(testnetResult.current.network).toBe("testnet");

    // Horizon URLs must differ
    expect(mainnetResult.current.config.horizonUrl).toBe(NETWORK_CONFIGS.mainnet.horizonUrl);
    expect(testnetResult.current.config.horizonUrl).toBe(NETWORK_CONFIGS.testnet.horizonUrl);

    // Network passphrases must differ
    expect(mainnetResult.current.config.networkPassphrase).toBe(
      NETWORK_CONFIGS.mainnet.networkPassphrase,
    );
    expect(testnetResult.current.config.networkPassphrase).toBe(
      NETWORK_CONFIGS.testnet.networkPassphrase,
    );
  });

  it("three simultaneous clients all report distinct network configurations", () => {
    const clients = [
      createNetworkClient({ network: "mainnet" }),
      createNetworkClient({ network: "testnet" }),
      createNetworkClient({ network: "futurenet" }),
    ] as const;

    const results = clients.map((client) =>
      renderHook(() => useStellarContext(), {
        wrapper: ({ children }) => (
          <NetworkClientProvider client={client}>{children}</NetworkClientProvider>
        ),
      }),
    );

    const networks = results.map((r) => r.result.current.network);
    expect(networks).toEqual(["mainnet", "testnet", "futurenet"]);

    const horizonUrls = results.map((r) => r.result.current.config.horizonUrl);
    // All URLs must be unique
    expect(new Set(horizonUrls).size).toBe(3);
  });
});
