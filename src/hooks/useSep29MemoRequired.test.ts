/**
 * @file useSep29MemoRequired.test.ts
 * @description Unit tests for useSep29MemoRequired (SEP-29 memo-required checks).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useSep29MemoRequired, Sep29MemoRequiredError } from "./useSep29MemoRequired";
import {
  checkDataEntriesForMemoRequired,
  validateMemoForDestination,
  SEP29_MEMO_REQUIRED_KEY,
} from "../utils/sep29";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const DESTINATION = "GAAZI4BCE7Y5L7S25K2LJKBJHW7X2UHLW4XY5R2DZPHFBUHE5PQ7L2UQ";

/** base64("1") === "MQ==" */
const MEMO_REQUIRED_DATA: Record<string, string> = {
  [SEP29_MEMO_REQUIRED_KEY]: "MQ==",
};

function accountResponse(data_attr: Record<string, string>, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : String(status),
    json: async () => ({ data_attr }),
    text: async () => JSON.stringify({ data_attr }),
  } as Response;
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ─── sep29 utils ──────────────────────────────────────────────────────────────

describe("checkDataEntriesForMemoRequired", () => {
  it("returns true when config.memo_required is base64('1')", () => {
    expect(checkDataEntriesForMemoRequired(MEMO_REQUIRED_DATA)).toBe(true);
  });

  it("returns false when the key is absent", () => {
    expect(checkDataEntriesForMemoRequired({})).toBe(false);
  });

  it("returns false when the value decodes to something other than '1'", () => {
    // base64("0") === "MA=="
    expect(checkDataEntriesForMemoRequired({ [SEP29_MEMO_REQUIRED_KEY]: "MA==" })).toBe(false);
  });
});

describe("validateMemoForDestination", () => {
  it("is always valid when memo is not required", () => {
    expect(validateMemoForDestination(false, undefined)).toEqual({ valid: true, message: null });
    expect(validateMemoForDestination(false, "")).toEqual({ valid: true, message: null });
  });

  it("is invalid when memo is required but absent", () => {
    const result = validateMemoForDestination(true, undefined);
    expect(result.valid).toBe(false);
    expect(result.message).toMatch(/requires a memo/);
  });

  it("is invalid when memo is required but empty", () => {
    expect(validateMemoForDestination(true, "  ")).toEqual(
      expect.objectContaining({ valid: false })
    );
  });

  it("is valid when memo is required and provided", () => {
    expect(validateMemoForDestination(true, "12345")).toEqual({ valid: true, message: null });
  });
});

// ─── Hook ─────────────────────────────────────────────────────────────────────

describe("useSep29MemoRequired — warning mode (default)", () => {
  it("resolves with memoRequired=false for accounts without the flag", async () => {
    fetchMock.mockResolvedValue(accountResponse({}));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL })
    );

    let resolved: Awaited<ReturnType<typeof result.current.checkAndValidate>> | undefined;
    await act(async () => {
      resolved = await result.current.checkAndValidate(DESTINATION, undefined);
    });

    expect(resolved?.memoRequired).toBe(false);
    expect(resolved?.memoMissing).toBe(false);
    expect(resolved?.warning).toBeNull();
    expect(result.current.lastResult).toEqual(resolved);
    expect(result.current.error).toBeNull();
  });

  it("surfaces memoMissing=true without throwing when memo is required but absent", async () => {
    fetchMock.mockResolvedValue(accountResponse(MEMO_REQUIRED_DATA));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL, enforcementMode: "warning" })
    );

    let resolved: Awaited<ReturnType<typeof result.current.checkAndValidate>> | undefined;
    await act(async () => {
      resolved = await result.current.checkAndValidate(DESTINATION, undefined);
    });

    expect(resolved?.memoRequired).toBe(true);
    expect(resolved?.memoMissing).toBe(true);
    expect(resolved?.warning).toMatch(/requires a memo/);
    expect(result.current.error).toBeNull();
  });

  it("resolves memoMissing=false when memo is required AND provided", async () => {
    fetchMock.mockResolvedValue(accountResponse(MEMO_REQUIRED_DATA));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL })
    );

    let resolved: Awaited<ReturnType<typeof result.current.checkAndValidate>> | undefined;
    await act(async () => {
      resolved = await result.current.checkAndValidate(DESTINATION, "12345");
    });

    expect(resolved?.memoRequired).toBe(true);
    expect(resolved?.memoMissing).toBe(false);
    expect(resolved?.warning).toBeNull();
  });
});

describe("useSep29MemoRequired — blocking mode", () => {
  it("throws Sep29MemoRequiredError when memo is required and absent", async () => {
    fetchMock.mockResolvedValue(accountResponse(MEMO_REQUIRED_DATA));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL, enforcementMode: "blocking" })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.checkAndValidate(DESTINATION, undefined);
      } catch (e) {
        thrown = e;
      }
    });

    expect(thrown).toBeInstanceOf(Sep29MemoRequiredError);
    expect((thrown as Sep29MemoRequiredError).destination).toBe(DESTINATION);
    expect(result.current.error).toBeInstanceOf(Sep29MemoRequiredError);
  });

  it("does not throw when memo is required and provided", async () => {
    fetchMock.mockResolvedValue(accountResponse(MEMO_REQUIRED_DATA));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL, enforcementMode: "blocking" })
    );

    let resolved: Awaited<ReturnType<typeof result.current.checkAndValidate>> | undefined;
    await act(async () => {
      resolved = await result.current.checkAndValidate(DESTINATION, "memo-text");
    });

    expect(resolved?.memoMissing).toBe(false);
    expect(result.current.error).toBeNull();
  });
});

describe("useSep29MemoRequired — check()", () => {
  it("returns not_found when account does not exist", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({}), text: async () => "{}" } as Response);
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL })
    );

    let resolved: Awaited<ReturnType<typeof result.current.check>> | undefined;
    await act(async () => {
      resolved = await result.current.check(DESTINATION);
    });

    expect(resolved?.status).toBe("not_found");
    expect(resolved?.memoRequired).toBe(false);
  });

  it("surfaces network errors", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL })
    );

    await act(async () => {
      await expect(result.current.check(DESTINATION)).rejects.toThrow(/Failed to fetch/);
    });
    expect(result.current.error).not.toBeNull();
  });
});

describe("useSep29MemoRequired — misc", () => {
  it("throws when horizonUrl is not provided", async () => {
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: null })
    );

    await act(async () => {
      await expect(
        result.current.checkAndValidate(DESTINATION, undefined)
      ).rejects.toThrow(/horizonUrl/);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reset clears lastResult and error", async () => {
    fetchMock.mockResolvedValue(accountResponse(MEMO_REQUIRED_DATA));
    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL })
    );

    await act(async () => {
      await result.current.checkAndValidate(DESTINATION, "memo");
    });

    act(() => result.current.reset());
    expect(result.current.lastResult).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("surfaces Horizon errors (non-404 failures)", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      json: async () => ({}),
      text: async () => "{}",
    } as Response);

    const { result } = renderHook(() =>
      useSep29MemoRequired({ horizonUrl: HORIZON_URL })
    );

    await act(async () => {
      await expect(result.current.check(DESTINATION)).rejects.toThrow(/500/);
    });
  });
});
