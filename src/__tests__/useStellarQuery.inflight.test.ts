/**
 * @file useStellarQuery.inflight.test.ts
 * @description Hook-level tests proving concurrent useStellarQuery instances
 *   asking for the same cacheKey share one in-flight request (#1332).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useStellarQuery } from "../hooks/useStellarQuery";
import { clearCache } from "../utils";
import { clearInFlight } from "../utils/inflight";

// ─── Mock context so the hook can render standalone ───────────────────────────

vi.mock("../context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../context")>()),
  useStellarContext: () => ({ networkEpoch: 0 }),
}));

const TEST_KEY = "test:inflight-key";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("useStellarQuery — in-flight deduplication", () => {
  beforeEach(() => {
    clearCache();
    clearInFlight();
    vi.clearAllMocks();
  });

  afterEach(() => {
    clearCache();
    clearInFlight();
  });

  it("concurrent instances with the same cacheKey share one fetcher call", async () => {
    const pending = deferred<{ balance: string }>();
    const fetcher = vi.fn(() => pending.promise);

    const first = renderHook(() =>
      useStellarQuery(fetcher, { cacheKey: TEST_KEY, cacheTtl: 0 }),
    );
    const second = renderHook(() =>
      useStellarQuery(fetcher, { cacheKey: TEST_KEY, cacheTtl: 0 }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Both instances mounted while the request was still in flight, so the
    // shared deduplicator must have collapsed them into a single call.
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ balance: "100.0000000" });
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(first.result.current.data).toEqual({ balance: "100.0000000" }));
    await waitFor(() => expect(second.result.current.data).toEqual({ balance: "100.0000000" }));

    expect(first.result.current.isLoading).toBe(false);
    expect(second.result.current.error).toBeNull();

    first.unmount();
    second.unmount();
  });

  it("in-flight entries are cleaned up after settlement so later mounts re-fetch", async () => {
    const pending = deferred<{ value: number }>();
    const firstFetcher = vi.fn(() => pending.promise);
    const secondFetcher = vi.fn(() => Promise.resolve({ value: 2 }));

    const first = renderHook(() =>
      useStellarQuery(firstFetcher, { cacheKey: TEST_KEY, cacheTtl: 0 }),
    );
    await act(async () => {
      pending.resolve({ value: 1 });
      await Promise.resolve();
    });
    await waitFor(() => expect(first.result.current.data).toEqual({ value: 1 }));
    first.unmount();

    const second = renderHook(() =>
      useStellarQuery(secondFetcher, { cacheKey: TEST_KEY, cacheTtl: 0 }),
    );

    await waitFor(() => expect(second.result.current.data).toEqual({ value: 2 }));
    expect(secondFetcher).toHaveBeenCalledTimes(1);

    second.unmount();
  });

  it("fires separate requests per instance when deduplicate is disabled", async () => {
    const pendingA = deferred<{ source: string }>();
    const pendingB = deferred<{ source: string }>();
    const fetcher = vi
      .fn()
      .mockImplementationOnce(() => pendingA.promise)
      .mockImplementationOnce(() => pendingB.promise);

    const first = renderHook(() =>
      useStellarQuery(fetcher, { cacheKey: TEST_KEY, cacheTtl: 0, deduplicate: false }),
    );
    const second = renderHook(() =>
      useStellarQuery(fetcher, { cacheKey: TEST_KEY, cacheTtl: 0, deduplicate: false }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetcher).toHaveBeenCalledTimes(2);

    await act(async () => {
      pendingA.resolve({ source: "a" });
      pendingB.resolve({ source: "b" });
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(first.result.current.data).toEqual({ source: "a" }));
    await waitFor(() => expect(second.result.current.data).toEqual({ source: "b" }));

    first.unmount();
    second.unmount();
  });
});
