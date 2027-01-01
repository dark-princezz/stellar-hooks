import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("./useFreighter", () => ({
  useFreighter: () => ({ publicKey: null, networkPassphrase: null, signTransaction: vi.fn() }),
}));
vi.mock("../context", () => ({ useStellarContext: () => ({ config: {} }) }));

import { useContractDeploy } from "./useContractDeploy";
import { useWasmUpload } from "./useWasmUpload";

describe("contract hooks without a connected wallet", () => {
  it("useContractDeploy reports that no wallet is connected", async () => {
    const { result } = renderHook(() => useContractDeploy());
    await act(async () => { await result.current.deploy("ab".repeat(32)); });
    expect(result.current.error?.message).toMatch(/not connected/);
  });

  it("useWasmUpload reports that no wallet is connected", async () => {
    const { result } = renderHook(() => useWasmUpload());
    await act(async () => { await result.current.upload(new Uint8Array([1])); });
    expect(result.current.error?.message).toMatch(/not connected/);
  });
});
