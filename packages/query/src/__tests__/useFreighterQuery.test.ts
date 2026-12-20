import { useMutation } from "@tanstack/react-query";
import { describe, it, expect, vi } from "vitest";
import { useFreighterQuery } from "../hooks/useFreighterQuery";
import { freighterKeys } from "../queryKeys";

const mockConnect = vi.fn();
const mockWallet = {
  isInstalled: true,
  isConnected: false,
  publicKey: null,
  network: null,
  networkPassphrase: null,
  isLoading: false,
  error: null,
  disconnect: vi.fn(),
  signTransaction: vi.fn(),
  signAuthEntry: vi.fn(),
  signBlob: vi.fn(),
};

vi.mock("stellar-hooks", () => ({
  useFreighter: () => ({ connect: mockConnect, ...mockWallet }),
}));

vi.mock("@tanstack/react-query", () => ({
  useMutation: vi.fn(({ mutationFn: _, mutationKey }) => ({
    mutate: vi.fn(),
    isPending: false,
    isError: false,
    isSuccess: false,
    error: null,
    _mutationKey: mutationKey,
  })),
}));

describe("useFreighterQuery", () => {
  it("returns connect, mutation flags, and wallet state", () => {
    const result = useFreighterQuery();

    expect(typeof result.connect).toBe("function");
    expect(result.isPending).toBe(false);
    expect(result.isError).toBe(false);
    expect(result.isSuccess).toBe(false);
    expect(result.error).toBeNull();
    expect(result.wallet).toMatchObject({
      isInstalled: true,
      isConnected: false,
      publicKey: null,
    });
  });

  it("uses the exported mutation key factory", () => {
    useFreighterQuery();

    const calls = vi.mocked(useMutation).mock.calls;
    const options = calls[calls.length - 1]?.[0];
    expect(options?.mutationKey).toEqual(freighterKeys.connect());
  });

  it("exposes sign helpers on wallet", () => {
    const result = useFreighterQuery();

    expect(typeof result.wallet.signTransaction).toBe("function");
    expect(typeof result.wallet.signAuthEntry).toBe("function");
    expect(typeof result.wallet.signBlob).toBe("function");
    expect(typeof result.wallet.disconnect).toBe("function");
  });
});
