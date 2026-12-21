import { describe, it, expect } from "vitest";
import { createGateCache } from "./gateCache";

describe("createGateCache", () => {
  it("returns a value while it is fresh and drops it after the window", () => {
    let now = 1_000;
    const cache = createGateCache<string>({ ttlMs: 100, now: () => now });
    cache.set("a", "yes");
    expect(cache.get("a")).toBe("yes");
    now += 99;
    expect(cache.get("a")).toBe("yes");
    now += 1;
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("does not store anything when ttlMs is 0", () => {
    const cache = createGateCache<string>({ ttlMs: 0 });
    cache.set("a", "yes");
    expect(cache.get("a")).toBeUndefined();
  });

  it("evicts the oldest entry past maxEntries", () => {
    const cache = createGateCache<number>({ ttlMs: 1000, maxEntries: 2 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
    expect(cache.get("c")).toBe(3);
  });

  it("supports delete and clear", () => {
    const cache = createGateCache<number>({ ttlMs: 1000 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.delete("a");
    expect(cache.get("a")).toBeUndefined();
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
