/**
 * @file useAccountRecovery.test.ts
 * @description Unit tests for the useAccountRecovery hook (SEP-30).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useAccountRecovery,
  buildSep30RequestBody,
  parseSep30RegistrationResponse,
  type AccountRecoveryRegistrationParams,
  type AccountRecoveryResult,
} from "./useAccountRecovery";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const RECOVERY_SERVER = "https://recovery.example.org";
const ACCOUNT = "GAAZI4BCE7Y5L7S25K2LJKBJHW7X2UHLW4XY5R2DZPHFBUHE5PQ7L2UQ";
const SIGNER_KEY = "GBLD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const JWT = "eyJhbGciOiJIUzI1NiJ9.test.token";

const REGISTRATION_PARAMS: AccountRecoveryRegistrationParams = {
  account: ACCOUNT,
  authToken: JWT,
  identities: [
    {
      role: "owner",
      authMethods: [{ type: "stellar_address", value: ACCOUNT }],
    },
  ],
};

const SUCCESS_BODY = {
  address: ACCOUNT,
  signers: [{ key: SIGNER_KEY }],
  identities: [{ role: "owner" }],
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

describe("buildSep30RequestBody", () => {
  it("converts camelCase authMethods to snake_case", () => {
    const body = buildSep30RequestBody([
      {
        role: "owner",
        authMethods: [
          { type: "stellar_address", value: ACCOUNT },
          { type: "phone_number", value: "+15550001111" },
        ],
      },
    ]);
    expect(body).toEqual({
      identities: [
        {
          role: "owner",
          auth_methods: [
            { type: "stellar_address", value: ACCOUNT },
            { type: "phone_number", value: "+15550001111" },
          ],
        },
      ],
    });
  });
});

describe("parseSep30RegistrationResponse", () => {
  it("parses a valid response", () => {
    const result = parseSep30RegistrationResponse(SUCCESS_BODY);
    expect(result.address).toBe(ACCOUNT);
    expect(result.signers).toEqual([{ key: SIGNER_KEY }]);
    expect(result.identities).toEqual([{ role: "owner" }]);
    expect(result.raw).toBe(SUCCESS_BODY);
  });

  it("throws when address is missing", () => {
    expect(() =>
      parseSep30RegistrationResponse({ signers: [], identities: [] })
    ).toThrow(/address/);
  });

  it("handles a response with no signers gracefully", () => {
    const result = parseSep30RegistrationResponse({ address: ACCOUNT, identities: [] });
    expect(result.signers).toEqual([]);
  });
});

// ─── Hook ─────────────────────────────────────────────────────────────────────

describe("useAccountRecovery", () => {
  it("registers the account and returns the signer key", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_BODY));
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    let resolved: AccountRecoveryResult | undefined;
    await act(async () => {
      resolved = await result.current.register(REGISTRATION_PARAMS);
    });

    expect(resolved?.address).toBe(ACCOUNT);
    expect(resolved?.signers).toEqual([{ key: SIGNER_KEY }]);
    expect(result.current.data).toEqual(resolved);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sends a PUT request to /accounts/{address} with Bearer auth and JSON body", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_BODY));
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      await result.current.register(REGISTRATION_PARAMS);
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${RECOVERY_SERVER}/accounts/${ACCOUNT}`);
    expect((init as RequestInit).method).toBe("PUT");
    expect((init as RequestInit).headers).toEqual(
      expect.objectContaining({
        Authorization: `Bearer ${JWT}`,
        "Content-Type": "application/json",
      })
    );
    const body = JSON.parse((init as RequestInit).body as string) as Record<string, unknown>;
    expect(body).toEqual(buildSep30RequestBody(REGISTRATION_PARAMS.identities));
  });

  it("supports multiple identities and auth methods", async () => {
    const multiIdentity: AccountRecoveryRegistrationParams = {
      account: ACCOUNT,
      authToken: JWT,
      identities: [
        {
          role: "owner",
          authMethods: [{ type: "stellar_address", value: ACCOUNT }],
        },
        {
          role: "sender",
          authMethods: [
            { type: "phone_number", value: "+15550001111" },
            { type: "email", value: "alice@example.com" },
          ],
        },
      ],
    };
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_BODY));
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      await result.current.register(multiIdentity);
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse((init as RequestInit).body as string) as {
      identities: Array<{ role: string; auth_methods: unknown[] }>;
    };
    expect(body.identities).toHaveLength(2);
    expect(body.identities[1].auth_methods).toHaveLength(2);
  });

  it("surfaces server error messages", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "account already registered" }, 409)
    );
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.register(REGISTRATION_PARAMS);
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Error).message).toBe("account already registered");
    expect(result.current.error?.message).toBe("account already registered");
    expect(result.current.data).toBeNull();
  });

  it("surfaces network errors", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    let thrown: unknown;
    await act(async () => {
      try {
        await result.current.register(REGISTRATION_PARAMS);
      } catch (e) {
        thrown = e;
      }
    });

    expect((thrown as Error).message).toMatch(/Failed to fetch/);
    expect(result.current.error).not.toBeNull();
  });

  it("throws when recoveryServerUrl is not provided", async () => {
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: null })
    );

    await act(async () => {
      await expect(result.current.register(REGISTRATION_PARAMS)).rejects.toThrow(
        /recoveryServerUrl/
      );
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when account is not provided", async () => {
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      await expect(
        result.current.register({ ...REGISTRATION_PARAMS, account: "" })
      ).rejects.toThrow(/account/);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when authToken is not provided", async () => {
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      await expect(
        result.current.register({ ...REGISTRATION_PARAMS, authToken: "" })
      ).rejects.toThrow(/authToken/);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when no identities are provided", async () => {
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      await expect(
        result.current.register({ ...REGISTRATION_PARAMS, identities: [] })
      ).rejects.toThrow(/identity/i);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("isLoading is true while the request is in flight", async () => {
    let resolveResponse!: (value: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => { resolveResponse = resolve; })
    );

    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    act(() => {
      void result.current.register(REGISTRATION_PARAMS);
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      resolveResponse(jsonResponse(SUCCESS_BODY));
    });

    expect(result.current.isLoading).toBe(false);
  });

  it("reset clears data and error", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SUCCESS_BODY));
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      await result.current.register(REGISTRATION_PARAMS);
    });

    expect(result.current.data).not.toBeNull();
    act(() => result.current.reset());
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("reset clears error state after a failed request", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "bad" }, 500));
    const { result } = renderHook(() =>
      useAccountRecovery({ recoveryServerUrl: RECOVERY_SERVER })
    );

    await act(async () => {
      try {
        await result.current.register(REGISTRATION_PARAMS);
      } catch {
        // expected
      }
    });

    expect(result.current.error).not.toBeNull();
    act(() => result.current.reset());
    expect(result.current.error).toBeNull();
  });
});
