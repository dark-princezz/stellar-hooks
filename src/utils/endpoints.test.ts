/**
 * @file endpoints.test.ts
 * @description Unit tests for ordered Horizon/RPC endpoint resolution and
 *   failover with temporary cooldown tracking (#1330).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  clearEndpointPools,
  createEndpointPool,
  endpointPoolKey,
  getOrCreateEndpointPool,
  resolveEndpointList,
  withEndpointFailover,
} from "./endpoints";

const CONFIG = {
  horizonUrl: "https://horizon-primary",
  sorobanRpcUrl: "https://rpc-primary",
  horizonFallbackUrls: ["https://horizon-fallback-a", "https://horizon-fallback-b"],
  sorobanRpcFallbackUrls: ["https://rpc-fallback"],
} as const;

describe("resolveEndpointList", () => {
  it("returns the primary endpoint followed by fallbacks in order", () => {
    expect(resolveEndpointList(CONFIG, "horizon")).toEqual([
      "https://horizon-primary",
      "https://horizon-fallback-a",
      "https://horizon-fallback-b",
    ]);
    expect(resolveEndpointList(CONFIG, "sorobanRpc")).toEqual([
      "https://rpc-primary",
      "https://rpc-fallback",
    ]);
  });

  it("returns only the primary when no fallbacks are configured", () => {
    const single = { horizonUrl: "https://only", sorobanRpcUrl: "https://only-rpc" };
    expect(resolveEndpointList(single, "horizon")).toEqual(["https://only"]);
    expect(resolveEndpointList(single, "sorobanRpc")).toEqual(["https://only-rpc"]);
  });

  it("drops duplicate and blank entries", () => {
    const messy = {
      horizonUrl: "https://same",
      sorobanRpcUrl: "https://same",
      horizonFallbackUrls: ["https://same", "  ", "https://same", "https://other"],
    };
    expect(resolveEndpointList(messy, "horizon")).toEqual([
      "https://same",
      "https://other",
    ]);
  });
});

describe("createEndpointPool", () => {
  it("prefers the primary endpoint until it fails", () => {
    const pool = createEndpointPool({
      endpoints: ["https://a", "https://b", "https://c"],
    });

    expect(pool.next()).toBe("https://a");
    expect(pool.available()).toEqual(["https://a", "https://b", "https://c"]);

    pool.reportFailure("https://a", new Error("boom"));
    expect(pool.next()).toBe("https://b");
    expect(pool.available()).toEqual(["https://b", "https://c"]);
    expect(pool.cooldownRemaining("https://a")).toBeGreaterThan(0);
    expect(pool.failures()).toHaveLength(1);
    expect(pool.failures()[0]?.message).toBe("boom");
  });

  it("clears failure state on success and on reset", () => {
    const pool = createEndpointPool({ endpoints: ["https://a", "https://b"] });

    pool.reportFailure("https://a", new Error("down"));
    pool.reportSuccess("https://a");
    expect(pool.next()).toBe("https://a");
    expect(pool.failures()).toHaveLength(0);

    pool.reportFailure("https://a", new Error("down again"));
    pool.reset();
    expect(pool.failures()).toHaveLength(0);
    expect(pool.cooldownRemaining("https://a")).toBe(0);
  });

  it("uses a custom clock and cooldown window", () => {
    let now = 1_000;
    const pool = createEndpointPool({
      endpoints: ["https://a", "https://b"],
      cooldownMs: 100,
      now: () => now,
    });

    pool.reportFailure("https://a", new Error("timeout"));
    expect(pool.cooldownRemaining("https://a")).toBe(100);

    now += 100;
    expect(pool.cooldownRemaining("https://a")).toBe(0);
    expect(pool.next()).toBe("https://a");
  });

  it("returns null from next() while every endpoint is cooling down", () => {
    const pool = createEndpointPool({ endpoints: ["https://a"] });
    pool.reportFailure("https://a", new Error("down"));
    expect(pool.next()).toBeNull();
    expect(pool.available()).toEqual([]);
  });
});

describe("withEndpointFailover", () => {
  beforeEach(() => {
    clearEndpointPools();
  });

  afterEach(() => {
    clearEndpointPools();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("advances to the next endpoint when the primary fails", async () => {
    const attempted: string[] = [];
    const attempt = vi.fn(async (endpoint: string) => {
      attempted.push(endpoint);
      if (endpoint === "https://a") throw new Error("primary down");
      return `ok:${endpoint}`;
    });

    const result = await withEndpointFailover({
      endpoints: ["https://a", "https://b"],
      attempt,
    });

    expect(result).toBe("ok:https://b");
    expect(attempted).toEqual(["https://a", "https://b"]);
  });

  it("records failures on the shared pool so later calls skip the broken endpoint", async () => {
    const pool = getOrCreateEndpointPool("horizon", ["https://a", "https://b"]);
    const attempt = vi.fn(async (endpoint: string) => {
      if (endpoint === "https://a") throw new Error("primary down");
      return endpoint;
    });

    await withEndpointFailover({ endpoints: ["https://a", "https://b"], attempt, pool });

    expect(pool.failures().map((f) => f.endpoint)).toEqual(["https://a"]);
    expect(pool.next()).toBe("https://b");

    // A second failover run starts from the healthy endpoint.
    const secondAttempt = vi.fn(async (endpoint: string) => endpoint);
    await withEndpointFailover({
      endpoints: ["https://a", "https://b"],
      attempt: secondAttempt,
      pool,
    });
    expect(secondAttempt).toHaveBeenCalledWith("https://b", expect.any(AbortSignal));
    expect(secondAttempt).not.toHaveBeenCalledWith("https://a", expect.any(AbortSignal));
  });

  it("resolves on the primary without recording any failure", async () => {
    const pool = createEndpointPool({ endpoints: ["https://a", "https://b"] });
    const attempt = vi.fn(async (endpoint: string) => endpoint);

    const result = await withEndpointFailover({
      endpoints: ["https://a", "https://b"],
      attempt,
      pool,
    });

    expect(result).toBe("https://a");
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(pool.failures()).toHaveLength(0);
  });

  it("treats a slow endpoint as a timeout and moves on", async () => {
    vi.useFakeTimers();

    const pool = createEndpointPool({ endpoints: ["https://a", "https://b"] });
    const attempt = vi.fn((endpoint: string) =>
      endpoint === "https://a"
        ? new Promise<string>(() => { /* never settles */ })
        : Promise.resolve("ok:https://b"),
    );

    const pending = withEndpointFailover({
      endpoints: ["https://a", "https://b"],
      attempt,
      pool,
      timeoutMs: 50,
    });
    const settled = await vi.advanceTimersByTimeAsync(50).then(() => pending);

    expect(settled).toBe("ok:https://b");
    expect(pool.failures()).toHaveLength(1);
    expect(pool.failures()[0]?.message).toContain("timed out");
    expect(pool.next()).toBe("https://b");
  });

  it("rejects with the last error once every endpoint has failed", async () => {
    const attempt = vi.fn(async (endpoint: string) => {
      throw new Error(`failed:${endpoint}`);
    });

    await expect(
      withEndpointFailover({ endpoints: ["https://a", "https://b"], attempt }),
    ).rejects.toThrow("failed:https://b");
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("rejects immediately with an abort error when the caller signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const attempt = vi.fn(async (endpoint: string) => endpoint);

    await expect(
      withEndpointFailover({
        endpoints: ["https://a", "https://b"],
        attempt,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(attempt).not.toHaveBeenCalled();
  });
});

describe("endpoint pool registry", () => {
  beforeEach(() => clearEndpointPools());
  afterEach(() => clearEndpointPools());

  it("keys pools by endpoint kind and ordered list, and reuses them", () => {
    expect(endpointPoolKey("horizon", ["https://a", "https://b"])).toBe(
      "horizon:https://a|https://b",
    );

    const first = getOrCreateEndpointPool("horizon", ["https://a"]);
    const second = getOrCreateEndpointPool("horizon", ["https://a"]);
    expect(second).toBe(first);

    clearEndpointPools();
    expect(getOrCreateEndpointPool("horizon", ["https://a"])).not.toBe(first);
  });
});
