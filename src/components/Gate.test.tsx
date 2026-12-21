import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const useAssetBalance = vi.fn();
vi.mock("../hooks/useAssetBalance", () => ({ useAssetBalance: (...args: unknown[]) => useAssetBalance(...args) }));

import { Gate } from "./Gate";

const KEY = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7" as never;
const asset = { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" };

function state(over: Record<string, unknown> = {}) {
  return { balance: null, isLoading: false, error: null, refetch: async () => {}, ...over };
}

describe("Gate", () => {
  beforeEach(() => useAssetBalance.mockReset());

  it("renders children when the balance meets the minimum", () => {
    useAssetBalance.mockReturnValue(state({ balance: { balance: "12.5000000" } }));
    render(
      <Gate publicKey={KEY} asset={asset} minAmount="10" fallback="locked">
        secret
      </Gate>
    );
    expect(screen.getByText("secret")).toBeTruthy();
  });

  it("renders the fallback when the balance is too low", () => {
    useAssetBalance.mockReturnValue(state({ balance: { balance: "1.0000000" } }));
    render(
      <Gate publicKey={KEY} asset={asset} minAmount="10" fallback="locked">
        secret
      </Gate>
    );
    expect(screen.getByText("locked")).toBeTruthy();
    expect(screen.queryByText("secret")).toBeNull();
  });

  it("renders the fallback when no account is connected", () => {
    useAssetBalance.mockReturnValue(state());
    render(
      <Gate publicKey={null} asset={asset} fallback="connect">
        secret
      </Gate>
    );
    expect(screen.getByText("connect")).toBeTruthy();
  });

  it("renders the loading node while loading", () => {
    useAssetBalance.mockReturnValue(state({ isLoading: true }));
    render(
      <Gate publicKey={KEY} asset={asset} loading="wait" fallback="locked">
        secret
      </Gate>
    );
    expect(screen.getByText("wait")).toBeTruthy();
  });
});
