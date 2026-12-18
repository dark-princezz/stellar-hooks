/**
 * @file useAnchorProgrammaticDeposit.test.ts
 * @description Unit tests for the useAnchorProgrammaticDeposit hook (SEP-6).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useAnchorProgrammaticDeposit,
  buildSep6DepositUrl,
  Sep6Error,
  type AnchorProgrammaticDepositParams,
} from "./useAnchorProgrammaticDeposit";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const ANCHOR_URL = "https://testanchor.stellar.org/sep6";
const ACCOUNT = "GAAZI4BCE7Y5L7S25K2LJKBJHW7X2UHLW4XY5R2DZPHFBUHE5PQ7L2UQ";
const JWT = "eyJhbGciOiJIUzI1NiJ9.test.token";

const SUCCESS_RESPONSE = {
  how: "Make a wire transfer to: Fake Bank 123, Account #456",
  id: "9421871e-0623-4356-b7b5-5996da122f3e",
  eta: 1800,
  min_amount: 1,
  max_amount: 10000,
  fee_fixed: 0.5,
  fee_percent: 0,
  extra_info: { message: "Transfer before 3 PM to get same-day processing" },
};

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

// ─── Helper unit tests ────────────────────────────────────────────────────────

describe("buildSep6DepositUrl", () => {
  it("builds a URL with required parameters", () => {
    const url = buildSep6DepositUrl(ANCHOR_URL, {
      assetCode: "USDC",
      account: ACCOUNT,
    });
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/sep6/deposit");
    expect(parsed.searchParams.get("asset_code")).toBe("USDC");
    expect(parsed.searchParams.get("account")).toBe(ACCOUNT);
  });

  it("includes all optional parameters when present", () => {
    const params: AnchorProgrammaticDepositParams = {
      assetCode: "USDC",
      account: ACCOUNT,
      assetIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      memo: "123456",
      memoType: "id",
      amount: "100",
      emailAddress: "alice@example.com",
      type: "bank_account",
      countryCode: "USA",
      quoteId: "quote-abc",
      extraParams: { wallet_name: "Demo Wallet" },
    };
    const url = buildSep6DepositUrl(ANCHOR_URL, params);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("asset_issuer")).toBe(params.assetIssuer!);
    expect(parsed.searchParams.get("memo")).toBe("123456");
    expect(parsed.searchParams.get("memo_type")).toBe("id");
    expect(parsed.searchParams.get("amount")).toBe("100");
    expect(parsed.searchParams.get("email_address")).toBe("alice@example.com");
    expect(parsed.searchParams.get("type")).toBe("bank_account");
    expect(parsed.searchParams.get("country_code")).toBe("USA");
    expect(parsed.searchParams.get("quote_id")).toBe("quote-abc");
    expect(parsed.searchParams.get("wallet_name")).toBe("Demo Wallet");
  });

  it("strips trailing slashes from the anchor URL", () => {
    const url = buildSep6DepositUrl(`${ANCHOR_URL}///`, { assetCode: "XLM", account: ACCOUNT });
    expect(url.startsWith("https://testanchor.stellar.org/sep6/deposit")).toBe(true);
  });
});

// ─── Hook tests ───────────────────────────────────────────────────────────────

describe("useAnchorProgrammaticDeposit", () => {
  it("returns deposit instructions on a successful request", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_RESPONSE));
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let resolved: Awaited<ReturnType<typeof result.current.deposit>> | undefined;
    await act(async () => {
      resolved = await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
    });

    expect(resolved).toEqual(
      expect.objectContaining({
        how: SUCCESS_RESPONSE.how,
        id: SUCCESS_RESPONSE.id,
        eta: SUCCESS_RESPONSE.eta,
        minAmount: SUCCESS_RESPONSE.min_amount,
        maxAmount: SUCCESS_RESPONSE.max_amount,
        feeFixed: SUCCESS_RESPONSE.fee_fixed,
        feePercent: SUCCESS_RESPONSE.fee_percent,
        extraInfo: SUCCESS_RESPONSE.extra_info,
      })
    );
    expect(result.current.data).toEqual(resolved);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sends an Authorization: Bearer header when authToken is provided", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_RESPONSE));
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    await act(async () => {
      await result.current.deposit({ assetCode: "USDC", account: ACCOUNT, authToken: JWT });
    });

    const [, init] = fetchMock.mock.calls[0];
    expect((init as RequestInit).headers).toEqual(
      expect.objectContaining({ Authorization: `Bearer ${JWT}` })
    );
  });

  it("omits the Authorization header when no authToken is given", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_RESPONSE));
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    await act(async () => {
      await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
    });

    const [, init] = fetchMock.mock.calls[0];
    expect((init as RequestInit).headers).not.toHaveProperty("Authorization");
  });

  it("throws and surfaces a Sep6Error for a customer_info_required (KYC) response", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          type: "customer_info_required",
          error: "Customer KYC is required before depositing",
          fields: { first_name: { description: "First name" } },
        },
        403
      )
    );
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.deposit({ assetCode: "USDC", account: ACCOUNT, authToken: JWT });
      } catch (e) {
        thrown = e;
      }
    });

    expect(thrown).toBeInstanceOf(Sep6Error);
    const err = thrown as Sep6Error;
    expect(err.kind).toBe("customer_info_required");
    expect(err.statusCode).toBe(403);
    expect(err.anchorType).toBe("customer_info_required");
    expect(err.fields).toEqual({ first_name: { description: "First name" } });
    expect(result.current.error).toBe(err);
    expect(result.current.data).toBeNull();
  });

  it("surfaces a Sep6Error for a non-interactive KYC response", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { type: "non_interactive_customer_info_needed", error: "KYC needed" },
        403
      )
    );
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Sep6Error).kind).toBe("customer_info_required");
  });

  it("throws a Sep6Error with kind=invalid_parameters for 400 responses", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "asset not supported" }, 400)
    );
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.deposit({ assetCode: "FOO", account: ACCOUNT });
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Sep6Error).kind).toBe("invalid_parameters");
    expect((thrown as Sep6Error).message).toBe("asset not supported");
  });

  it("throws a Sep6Error with kind=authentication_required for 401 responses", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "authentication required" }, 401)
    );
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Sep6Error).kind).toBe("authentication_required");
  });

  it("throws a Sep6Error with kind=network_error when fetch itself throws", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Sep6Error).kind).toBe("network_error");
    expect(result.current.error).toBeInstanceOf(Sep6Error);
  });

  it("throws when anchorUrl is not provided", async () => {
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: null })
    );

    await act(async () => {
      await expect(
        result.current.deposit({ assetCode: "USDC", account: ACCOUNT })
      ).rejects.toThrow(/anchorUrl/);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("isLoading is true while the request is in flight", async () => {
    let resolveResponse!: (value: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => { resolveResponse = resolve; })
    );

    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    act(() => {
      void result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      resolveResponse(jsonResponse(SUCCESS_RESPONSE));
    });

    expect(result.current.isLoading).toBe(false);
  });

  it("reset clears data and error", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_RESPONSE));
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    await act(async () => {
      await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
    });

    expect(result.current.data).not.toBeNull();
    act(() => result.current.reset());
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("reset clears error state after a failed request", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "bad request" }, 400));
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    await act(async () => {
      try {
        await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
      } catch {
        // expected
      }
    });

    expect(result.current.error).not.toBeNull();
    act(() => result.current.reset());
    expect(result.current.error).toBeNull();
  });

  it("includes structured instructions when the anchor provides them", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        ...SUCCESS_RESPONSE,
        instructions: {
          bank_account_number: {
            value: "13719713158835300",
            description: "US bank account number",
          },
        },
      })
    );
    const { result } = renderHook(() =>
      useAnchorProgrammaticDeposit({ anchorUrl: ANCHOR_URL })
    );

    let resolved: Awaited<ReturnType<typeof result.current.deposit>> | undefined;
    await act(async () => {
      resolved = await result.current.deposit({ assetCode: "USDC", account: ACCOUNT });
    });

    expect(resolved?.instructions?.bank_account_number.value).toBe("13719713158835300");
  });
});
