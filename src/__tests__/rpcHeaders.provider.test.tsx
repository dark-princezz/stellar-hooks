import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { StellarHooksProvider, StellarProvider, useStellarContext } from "../context";
import type { CustomNetworkConfig } from "../types";
import type { StorageAdapter } from "../utils/storageAdapter";

function memoryStorage(): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  } as StorageAdapter & { data: Map<string, string> };
}

describe("StellarProvider rpcHeaders / horizonHeaders", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes configured headers on the network config", () => {
    const storage = memoryStorage();
    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <StellarProvider
          network="testnet"
          storageAdapter={storage}
          rpcHeaders={{ Authorization: "Bearer s" }}
          horizonHeaders={{ "x-api-key": "h" }}
        >
          {children}
        </StellarProvider>
      ),
    });

    expect(result.current.config.rpcHeaders).toEqual({ Authorization: "Bearer s" });
    expect(result.current.config.horizonHeaders).toEqual({ "x-api-key": "h" });
    expect(result.current.config.sorobanRpcUrl).toBe("https://soroban-testnet.stellar.org");
  });

  it("leaves the default config untouched when no headers are given", () => {
    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <StellarProvider network="testnet" storageAdapter={memoryStorage()}>
          {children}
        </StellarProvider>
      ),
    });

    expect("rpcHeaders" in result.current.config).toBe(false);
    expect("horizonHeaders" in result.current.config).toBe(false);
  });

  it("keeps config referentially stable when inline header objects have the same content", () => {
    const storage = memoryStorage();
    let token = "a";
    const { result, rerender } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <StellarHooksProvider network="testnet" storageAdapter={storage} rpcHeaders={{ "x-api-key": token }}>
          {children}
        </StellarHooksProvider>
      ),
    });

    const first = result.current.config;
    rerender();
    expect(result.current.config).toBe(first);

    token = "b";
    rerender();
    expect(result.current.config).not.toBe(first);
    expect(result.current.config.rpcHeaders).toEqual({ "x-api-key": "b" });
  });

  it("reads headers from customConfig on a custom network", () => {
    const customConfig: CustomNetworkConfig = {
      network: "custom",
      horizonUrl: "https://horizon.private.example",
      sorobanRpcUrl: "https://rpc.private.example",
      networkPassphrase: "Private ; 2026",
      rpcHeaders: { "x-api-key": "from-custom" },
    };
    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <StellarProvider network="custom" customConfig={customConfig} storageAdapter={memoryStorage()}>
          {children}
        </StellarProvider>
      ),
    });

    expect(result.current.config.sorobanRpcUrl).toBe("https://rpc.private.example");
    expect(result.current.config.rpcHeaders).toEqual({ "x-api-key": "from-custom" });
  });

  it("never persists header values when switching to a custom network", () => {
    const storage = memoryStorage();
    const { result } = renderHook(() => useStellarContext(), {
      wrapper: ({ children }) => (
        <StellarProvider network="testnet" storageAdapter={storage}>
          {children}
        </StellarProvider>
      ),
    });

    act(() => {
      result.current.switchNetwork("custom", {
        network: "custom",
        horizonUrl: "https://horizon.private.example",
        sorobanRpcUrl: "https://rpc.private.example",
        networkPassphrase: "Private ; 2026",
        rpcHeaders: { Authorization: "Bearer never-store-me" },
        horizonHeaders: { "x-api-key": "never-store-me-either" },
      });
    });

    const persisted = storage.data.get("stellar-hooks:custom-config") ?? "";
    expect(persisted).toContain("https://rpc.private.example");
    expect(persisted).not.toContain("never-store-me");
    expect(persisted).not.toContain("rpcHeaders");
  });
});
