import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useSignMessage } from "./useSignMessage";
import { ErrorCode, StellarHookError } from "../utils/errors";
import { unsafeAsPublicKey, type StellarPublicKey } from "../types";
import type { WalletInfo } from "../wallets/types";

const { mockWallet } = vi.hoisted(() => ({
  mockWallet: {
    activeWalletInfo: null as WalletInfo | null,
    activeWallet: null as string | null,
    isConnected: false,
    isSigningMessage: false,
    signMessage: vi.fn(),
    clearError: vi.fn(),
    publicKey: null as StellarPublicKey | null,
    availableWallets: [] as string[],
    connect: vi.fn(),
    setActiveWallet: vi.fn(),
    error: null as Error | null,
  },
}));

vi.mock("./useWallet", () => ({
  useWallet: () => mockWallet,
}));

const freighter: WalletInfo = {
  id: "freighter",
  name: "Freighter",
  isInstalled: true,
  meta: {
    name: "Freighter",
    description: "Browser extension",
    iconUrl: "",
    installUrl: "https://www.freighter.app",
    supportsSignMessage: true,
    supportsSignAuthEntry: true,
  },
};

const xbull: WalletInfo = {
  ...freighter,
  id: "xbull",
  name: "xBull",
  meta: { ...freighter.meta, name: "xBull", supportsSignMessage: false },
};

function connected(wallet: WalletInfo) {
  mockWallet.activeWalletInfo = wallet;
  mockWallet.activeWallet = wallet.id;
  mockWallet.isConnected = true;
  mockWallet.publicKey = unsafeAsPublicKey(
    "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  );
}

describe("useSignMessage", () => {
  beforeEach(() => {
    mockWallet.activeWalletInfo = null;
    mockWallet.activeWallet = null;
    mockWallet.isConnected = false;
    mockWallet.isSigningMessage = false;
    mockWallet.publicKey = null;
    mockWallet.error = null;
    mockWallet.signMessage.mockReset();
    mockWallet.clearError.mockReset();
  });

  it("returns the signature from the connected wallet", async () => {
    connected(freighter);
    mockWallet.signMessage.mockResolvedValue("c2lnbmF0dXJl");
    const { result } = renderHook(() => useSignMessage());

    let signature = "";
    await act(async () => {
      signature = await result.current.signMessage("hello", { accountToSign: "GABC" });
    });

    expect(signature).toBe("c2lnbmF0dXJl");
    expect(result.current.signature).toBe("c2lnbmF0dXJl");
    expect(result.current.isSupported).toBe(true);
    expect(mockWallet.signMessage).toHaveBeenCalledWith("hello", { accountToSign: "GABC" });
  });

  it("rejects when no wallet is connected", async () => {
    const { result } = renderHook(() => useSignMessage());

    await act(async () => {
      await expect(result.current.signMessage("hello")).rejects.toMatchObject({
        code: ErrorCode.WALLET_NOT_CONNECTED,
      });
    });
    expect(mockWallet.signMessage).not.toHaveBeenCalled();
  });

  it("rejects wallets that do not support message signing", async () => {
    connected(xbull);
    const { result } = renderHook(() => useSignMessage());

    expect(result.current.isSupported).toBe(false);
    await act(async () => {
      await expect(result.current.signMessage("hello")).rejects.toMatchObject({
        code: ErrorCode.UNSUPPORTED_OPERATION,
      });
    });
    expect(mockWallet.signMessage).not.toHaveBeenCalled();
  });

  it("rejects an empty message before calling the wallet", async () => {
    connected(freighter);
    const { result } = renderHook(() => useSignMessage());

    await act(async () => {
      await expect(result.current.signMessage("")).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
      });
    });
    expect(mockWallet.signMessage).not.toHaveBeenCalled();
  });

  it("wraps wallet errors and exposes them on error", async () => {
    connected(freighter);
    mockWallet.signMessage.mockRejectedValue(new Error("Wallet exploded"));
    const { result } = renderHook(() => useSignMessage());

    await act(async () => {
      await expect(result.current.signMessage("hello")).rejects.toBeInstanceOf(StellarHookError);
    });

    expect(result.current.error?.message).toContain("Wallet exploded");
    expect((result.current.error as StellarHookError).code).toBe(ErrorCode.WALLET_SIGN_FAILED);
  });

  it("preserves user rejections as USER_REJECTED", async () => {
    connected(freighter);
    mockWallet.signMessage.mockRejectedValue(new Error("User denied the request"));
    const { result } = renderHook(() => useSignMessage());

    await act(async () => {
      await expect(result.current.signMessage("hello")).rejects.toMatchObject({
        code: ErrorCode.USER_REJECTED,
      });
    });
  });

  it("reset clears the signature and error", async () => {
    connected(freighter);
    mockWallet.signMessage.mockResolvedValue("signature");
    const { result } = renderHook(() => useSignMessage());

    await act(async () => {
      await result.current.signMessage("hello");
    });
    expect(result.current.signature).toBe("signature");

    act(() => result.current.reset());

    expect(result.current.signature).toBeNull();
    expect(result.current.error).toBeNull();
    expect(mockWallet.clearError).toHaveBeenCalled();
  });
});
