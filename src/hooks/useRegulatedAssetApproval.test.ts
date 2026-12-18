/**
 * @file useRegulatedAssetApproval.test.ts
 * @description Unit tests for the useRegulatedAssetApproval hook (SEP-8).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useRegulatedAssetApproval,
  parseSep8Response,
  type Sep8ApprovalResult,
} from "./useRegulatedAssetApproval";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const APPROVAL_SERVER = "https://approval.example.com/tx-approve";
const XDR = "AAAAAgAAAABBPmJdpV6K...==";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : String(status),
    text: async () => JSON.stringify(body),
    json: async () => body,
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

// ─── parseSep8Response ────────────────────────────────────────────────────────

describe("parseSep8Response", () => {
  it("parses an approved response", () => {
    const result = parseSep8Response({ status: "approved", tx: XDR, message: "All good" });
    expect(result).toEqual({ status: "approved", tx: XDR, message: "All good" });
  });

  it("throws for an approved response without tx", () => {
    expect(() => parseSep8Response({ status: "approved" })).toThrow(/tx/);
  });

  it("parses a rejected response", () => {
    const result = parseSep8Response({ status: "rejected", error: "Insufficient trust" });
    expect(result).toEqual({ status: "rejected", error: "Insufficient trust" });
  });

  it("uses a default message for rejected response without error field", () => {
    const result = parseSep8Response({ status: "rejected" }) as { status: string; error: string };
    expect(result.error).toMatch(/rejected/);
  });

  it("parses an action_required response", () => {
    const result = parseSep8Response({
      status: "action_required",
      action_url: "https://example.com/kyc",
      action_method: "POST",
      action_fields: ["email", "photo_id_front"],
      message: "Please complete KYC",
    });
    expect(result).toEqual({
      status: "action_required",
      actionUrl: "https://example.com/kyc",
      actionMethod: "POST",
      actionFields: ["email", "photo_id_front"],
      message: "Please complete KYC",
    });
  });

  it("parses an action_required response with only a message", () => {
    const result = parseSep8Response({
      status: "action_required",
      message: "Contact support",
    });
    expect(result).toEqual({
      status: "action_required",
      actionUrl: undefined,
      actionMethod: undefined,
      actionFields: undefined,
      message: "Contact support",
    });
  });

  it("parses a revised response", () => {
    const result = parseSep8Response({ status: "revised", tx: XDR });
    expect(result).toEqual({ status: "revised", tx: XDR, message: undefined });
  });

  it("throws for an unrecognised status", () => {
    expect(() => parseSep8Response({ status: "pending" })).toThrow(/unrecognised/);
  });
});

// ─── Hook tests ───────────────────────────────────────────────────────────────

describe("useRegulatedAssetApproval", () => {
  it("resolves with status=approved and stores result", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ status: "approved", tx: XDR }));
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    let resolved: Sep8ApprovalResult | undefined;
    await act(async () => {
      resolved = await result.current.submit(XDR);
    });

    expect(resolved).toEqual({ status: "approved", tx: XDR, message: undefined });
    expect(result.current.result).toEqual(resolved);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("POSTs to the approval server with the XDR in the body", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ status: "approved", tx: XDR }));
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    await act(async () => {
      await result.current.submit(XDR);
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(APPROVAL_SERVER);
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toEqual(
      expect.objectContaining({ "Content-Type": "application/json" })
    );
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ tx: XDR });
  });

  it("resolves with status=rejected and stores result without setting error", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ status: "rejected", error: "Asset is restricted" })
    );
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    let resolved: Sep8ApprovalResult | undefined;
    await act(async () => {
      resolved = await result.current.submit(XDR);
    });

    expect(resolved?.status).toBe("rejected");
    if (resolved?.status === "rejected") {
      expect(resolved.error).toBe("Asset is restricted");
    }
    // A SEP-8 rejection is NOT a hook-level error
    expect(result.current.error).toBeNull();
    expect(result.current.result?.status).toBe("rejected");
  });

  it("handles rejected response coming as a 400 HTTP status", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ status: "rejected", error: "Insufficient trust" }, 400)
    );
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    let resolved: Sep8ApprovalResult | undefined;
    await act(async () => {
      resolved = await result.current.submit(XDR);
    });

    expect(resolved?.status).toBe("rejected");
    expect(result.current.error).toBeNull();
  });

  it("resolves with status=action_required", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        status: "action_required",
        action_url: "https://example.com/kyc",
        action_method: "GET",
        message: "Complete KYC",
      })
    );
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    let resolved: Sep8ApprovalResult | undefined;
    await act(async () => {
      resolved = await result.current.submit(XDR);
    });

    expect(resolved?.status).toBe("action_required");
    if (resolved?.status === "action_required") {
      expect(resolved.actionUrl).toBe("https://example.com/kyc");
      expect(resolved.actionMethod).toBe("GET");
      expect(resolved.message).toBe("Complete KYC");
    }
    expect(result.current.error).toBeNull();
  });

  it("throws and sets error for HTTP errors (not SEP-8 rejections)", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "Internal server error" }, 500)
    );
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.submit(XDR);
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Error).message).toBe("Internal server error");
    expect(result.current.error?.message).toBe("Internal server error");
    expect(result.current.result).toBeNull();
  });

  it("throws and sets error for network failures", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.submit(XDR);
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Error).message).toMatch(/Failed to fetch/);
    expect(result.current.error).not.toBeNull();
  });

  it("throws when approvalServer is not provided", async () => {
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: null })
    );

    await act(async () => {
      await expect(result.current.submit(XDR)).rejects.toThrow(/approvalServer/);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when xdr is not provided", async () => {
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    await act(async () => {
      await expect(result.current.submit("")).rejects.toThrow(/xdr/);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("isLoading is true while the request is in flight", async () => {
    let resolveResponse!: (value: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => { resolveResponse = resolve; })
    );

    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    act(() => {
      void result.current.submit(XDR);
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      resolveResponse(jsonResponse({ status: "approved", tx: XDR }));
    });

    expect(result.current.isLoading).toBe(false);
  });

  it("reset clears result and error", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ status: "approved", tx: XDR }));
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    await act(async () => {
      await result.current.submit(XDR);
    });

    expect(result.current.result).not.toBeNull();
    act(() => result.current.reset());
    expect(result.current.result).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("reset clears error state after a failed request", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "bad" }, 500));
    const { result } = renderHook(() =>
      useRegulatedAssetApproval({ approvalServer: APPROVAL_SERVER })
    );

    await act(async () => {
      try {
        await result.current.submit(XDR);
      } catch {
        // expected
      }
    });

    expect(result.current.error).not.toBeNull();
    act(() => result.current.reset());
    expect(result.current.error).toBeNull();
  });
});
