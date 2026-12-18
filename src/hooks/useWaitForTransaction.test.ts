import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useWaitForTransaction } from "./useWaitForTransaction";
import { ErrorCode } from "../utils/errors";

const HASH = "a".repeat(64);

const { mockStatus } = vi.hoisted(() => ({
  mockStatus: {
    status: "idle" as "idle" | "pending" | "success" | "failed",
    ledger: null as number | null,
    resultXdr: null as string | null,
    hash: null as string | null,
    isLoading: false,
    error: null as Error | null,
    isComplete: false,
    refetch: vi.fn(),
    reset: vi.fn(),
  },
}));

vi.mock("./useTransactionStatus", () => ({
  useTransactionStatus: () => mockStatus,
}));

describe("useWaitForTransaction", () => {
  beforeEach(() => {
    mockStatus.status = "idle";
    mockStatus.ledger = null;
    mockStatus.resultXdr = null;
    mockStatus.hash = null;
    mockStatus.isLoading = false;
    mockStatus.error = null;
    mockStatus.isComplete = false;
    mockStatus.refetch.mockReset();
    mockStatus.reset.mockReset();
  });

  it("stays idle without a hash", () => {
    const { result } = renderHook(() => useWaitForTransaction(null));
    expect(result.current.status).toBe("idle");
    expect(result.current.isPending).toBe(false);
  });

  it("returns the confirmed result", async () => {
    mockStatus.status = "success";
    mockStatus.ledger = 1234;
    mockStatus.resultXdr = "result-xdr";
    mockStatus.isComplete = true;
    const onSuccess = vi.fn();

    const { result } = renderHook(() => useWaitForTransaction(HASH, { onSuccess }));

    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.data).toEqual({
      hash: HASH,
      ledger: 1234,
      resultXdr: "result-xdr",
    });
    expect(result.current.failure).toBeNull();
    expect(result.current.isSuccess).toBe(true);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("returns a typed failure when the transaction fails on-chain", async () => {
    mockStatus.status = "failed";
    mockStatus.ledger = 1240;
    mockStatus.resultXdr = "failed-xdr";
    mockStatus.isComplete = true;
    const onFailure = vi.fn();

    const { result } = renderHook(() => useWaitForTransaction(HASH, { onFailure }));

    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(result.current.failure).toMatchObject({
      code: ErrorCode.TRANSACTION_FAILED,
      hash: HASH,
      ledger: 1240,
      resultXdr: "failed-xdr",
    });
    expect(result.current.isError).toBe(true);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it("returns a timeout failure when the wait expires", async () => {
    mockStatus.status = "pending";
    const { result } = renderHook(() =>
      useWaitForTransaction(HASH, { timeoutSeconds: 0.01 }),
    );

    await waitFor(() => expect(result.current.status).toBe("failed"), { timeout: 1000 });
    expect(result.current.failure?.code).toBe(ErrorCode.TRANSACTION_TIMEOUT);
    expect(result.current.failure?.message).toContain("did not reach a final status");
  });

  it("does not report a timeout when the transaction completes first", async () => {
    mockStatus.status = "success";
    mockStatus.ledger = 5;
    mockStatus.isComplete = true;

    const { result } = renderHook(() =>
      useWaitForTransaction(HASH, { timeoutSeconds: 0.01 }),
    );

    await waitFor(() => expect(result.current.status).toBe("success"));
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(result.current.failure).toBeNull();
  });

  it("refetches and resets through the status hook", async () => {
    mockStatus.status = "pending";
    const { result } = renderHook(() => useWaitForTransaction(HASH));

    await act(async () => {
      await result.current.refetch();
    });
    expect(mockStatus.refetch).toHaveBeenCalledTimes(1);

    act(() => result.current.reset());
    expect(mockStatus.reset).toHaveBeenCalledTimes(1);
  });

  it("surfaces polling errors without treating them as final", () => {
    mockStatus.status = "pending";
    mockStatus.error = new Error("RPC unavailable");
    const { result } = renderHook(() => useWaitForTransaction(HASH));

    expect(result.current.error?.message).toBe("RPC unavailable");
    expect(result.current.status).toBe("pending");
  });
});
