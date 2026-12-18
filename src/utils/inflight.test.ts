/**
 * @file inflight.test.ts
 * @description Unit tests for the shared in-flight request deduplicator (#1332).
 *   Covers shared execution, settlement cleanup, post-settle TTL reuse,
 *   per-caller abort semantics, and cache introspection helpers.
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  clearInFlight,
  dedupeRequest,
  getInFlightCount,
} from "./inflight";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("dedupeRequest", () => {
  beforeEach(() => {
    clearInFlight();
  });

  afterEach(() => {
    clearInFlight();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("shares a single underlying request across concurrent callers", async () => {
    const pending = deferred<number>();
    const fn = vi.fn(() => pending.promise);

    const first = dedupeRequest("shared:key", fn);
    const second = dedupeRequest("shared:key", fn);
    const third = dedupeRequest("shared:key", fn);

    expect(fn).toHaveBeenCalledTimes(1);
    expect(getInFlightCount()).toBe(1);

    pending.resolve(42);
    await expect(Promise.all([first, second, third])).resolves.toEqual([42, 42, 42]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("hands the shared request's abort signal to the fetcher", async () => {
    const pending = deferred<number>();
    const fn = vi.fn((_signal: AbortSignal) => pending.promise);

    void dedupeRequest("signal:key", fn);
    expect(fn).toHaveBeenCalledTimes(1);
    const signal = fn.mock.calls[0]?.[0] as AbortSignal;
    expect(signal).toBeInstanceOf(AbortSignal);

    pending.resolve(1);
    await Promise.resolve();
  });

  it("removes the entry once the request settles successfully", async () => {
    const firstFn = vi.fn(() => Promise.resolve("a"));
    const secondFn = vi.fn(() => Promise.resolve("b"));

    await dedupeRequest("settle:key", firstFn);
    expect(getInFlightCount()).toBe(0);

    const result = await dedupeRequest("settle:key", secondFn);
    expect(secondFn).toHaveBeenCalledTimes(1);
    expect(result).toBe("b");
  });

  it("propagates rejections to every caller and clears the entry", async () => {
    const failure = new Error("boom");
    const pending = deferred<number>();
    const fn = vi.fn(() => pending.promise);

    const callers = [
      dedupeRequest("reject:key", fn),
      dedupeRequest("reject:key", fn),
    ];
    pending.reject(failure);

    await Promise.allSettled(callers);
    await expect(callers[0]).rejects.toBe(failure);
    await expect(callers[1]).rejects.toBe(failure);
    expect(getInFlightCount()).toBe(0);

    // A later caller must start a fresh request rather than replaying the failure.
    const recovered = await dedupeRequest("reject:key", () => Promise.resolve(7));
    expect(recovered).toBe(7);
  });

  it("treats a synchronous throw from the fetcher as a rejection", async () => {
    const fn = vi.fn(() => {
      throw new Error("sync boom");
    });

    await expect(dedupeRequest("sync:key", fn)).rejects.toThrow("sync boom");
    expect(getInFlightCount()).toBe(0);
  });

  it("keeps a successful result for the configured TTL, then expires it", async () => {
    vi.useFakeTimers();

    const firstFn = vi.fn(() => Promise.resolve("cached"));
    const withinTtlFn = vi.fn(() => Promise.resolve("within"));
    const afterTtlFn = vi.fn(() => Promise.resolve("after"));

    await dedupeRequest("ttl:key", firstFn, { ttl: 1000 });
    expect(getInFlightCount()).toBe(1);

    // Still inside the TTL window: the settled result is reused verbatim.
    const withinTtl = await dedupeRequest("ttl:key", withinTtlFn, { ttl: 1000 });
    expect(withinTtl).toBe("cached");
    expect(withinTtlFn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(getInFlightCount()).toBe(0);

    const afterTtl = await dedupeRequest("ttl:key", afterTtlFn, { ttl: 1000 });
    expect(afterTtl).toBe("after");
    expect(afterTtlFn).toHaveBeenCalledTimes(1);
  });

  it("never keeps a rejected result, even with a TTL configured", async () => {
    vi.useFakeTimers();

    await expect(
      dedupeRequest("ttl-reject:key", () => Promise.reject(new Error("no")), { ttl: 1000 }),
    ).rejects.toThrow("no");

    expect(getInFlightCount()).toBe(0);
  });

  it("rejects only the aborting caller while the shared request keeps running", async () => {
    const pending = deferred<number>();
    const fn = vi.fn(() => pending.promise);
    const controller = new AbortController();

    const staying = dedupeRequest("abort:key", fn);
    const leaving = dedupeRequest("abort:key", fn, { signal: controller.signal });

    controller.abort();
    await expect(leaving).rejects.toMatchObject({ name: "AbortError" });

    // The remaining caller still receives the eventual result.
    pending.resolve(9);
    await expect(staying).resolves.toBe(9);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("aborts the shared request once every signal-bearing caller has aborted", async () => {
    const pending = deferred<number>();
    const fn = vi.fn((signal: AbortSignal) => {
      signal.addEventListener("abort", () => pending.reject(new Error("aborted")));
      return pending.promise;
    });

    const controller = new AbortController();
    const caller = dedupeRequest("all-abort:key", fn, { signal: controller.signal });
    caller.catch(() => undefined);

    const signal = fn.mock.calls[0]?.[0] as AbortSignal;
    expect(signal.aborted).toBe(false);

    controller.abort();
    await Promise.resolve();
    expect(signal.aborted).toBe(true);
    expect(getInFlightCount()).toBe(0);
  });

  it("rejects immediately when the caller's signal is already aborted", async () => {
    const fn = vi.fn(() => Promise.resolve("unused"));
    const controller = new AbortController();
    controller.abort();

    await expect(
      dedupeRequest("pre-abort:key", fn, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    // The entry is cleaned up so later callers can start fresh.
    expect(getInFlightCount()).toBe(0);
  });

  it("clearInFlight forgets a pending key without aborting its callers", async () => {
    const pending = deferred<number>();
    const fn = vi.fn(() => pending.promise);

    const caller = dedupeRequest("clear:key", fn);
    clearInFlight("clear:key");
    expect(getInFlightCount()).toBe(0);

    pending.resolve(5);
    await expect(caller).resolves.toBe(5);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
