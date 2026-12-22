import { describe, it, expect, vi, beforeEach } from "vitest";

const loadAccount = vi.fn();
vi.mock("../serverFactory", () => ({
  createHorizonServer: () => ({ loadAccount }),
}));

import { verifyGateEligibility, type GateEligibilityResult } from "./verifyGateEligibility";
import { createGateCache } from "../gateCache";

const KEY = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const config = { horizonUrl: "https://horizon-testnet.stellar.org" };

const usdc = { code: "USDC", issuer: ISSUER };

function account(balances: Array<Record<string, string>>) {
  return { balances };
}

describe("verifyGateEligibility", () => {
  beforeEach(() => {
    loadAccount.mockReset();
  });

  it("is eligible when the balance meets the minimum", async () => {
    loadAccount.mockResolvedValue(
      account([{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, balance: "10.5000000" }])
    );
    const result = await verifyGateEligibility({ publicKey: KEY, asset: usdc, minAmount: "10", config });
    expect(result).toMatchObject({ eligible: true, reason: "ok", balance: "10.5000000", cached: false });
  });

  it("reports insufficient, no-balance and account-not-found", async () => {
    loadAccount.mockResolvedValueOnce(
      account([{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, balance: "1.0000000" }])
    );
    expect((await verifyGateEligibility({ publicKey: KEY, asset: usdc, minAmount: "10", config })).reason).toBe(
      "insufficient"
    );

    loadAccount.mockResolvedValueOnce(account([{ asset_type: "native", balance: "5.0000000" }]));
    expect((await verifyGateEligibility({ publicKey: KEY, asset: usdc, config })).reason).toBe("no-balance");

    loadAccount.mockRejectedValueOnce({ response: { status: 404 } });
    const missing = await verifyGateEligibility({ publicKey: KEY, asset: "native", config });
    expect(missing).toMatchObject({ eligible: false, reason: "account-not-found", balance: "0" });
  });

  it("rethrows non-404 Horizon errors", async () => {
    loadAccount.mockRejectedValue({ response: { status: 500 } });
    await expect(verifyGateEligibility({ publicKey: KEY, asset: "native", config })).rejects.toBeTruthy();
  });

  it("rejects an invalid key or minimum amount", async () => {
    await expect(verifyGateEligibility({ publicKey: "nope", asset: "native", config })).rejects.toThrow();
    await expect(
      verifyGateEligibility({ publicKey: KEY, asset: "native", minAmount: "-1", config })
    ).rejects.toThrow(/minAmount/);
  });

  it("reuses a fresh cached result and honours forceRefresh", async () => {
    loadAccount.mockResolvedValue(account([{ asset_type: "native", balance: "100.0000000" }]));
    const cache = createGateCache<GateEligibilityResult>({ ttlMs: 60_000 });
    const input = { publicKey: KEY, asset: "native" as const, minAmount: "1", config, cache };

    const first = await verifyGateEligibility(input);
    const second = await verifyGateEligibility(input);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(loadAccount).toHaveBeenCalledTimes(1);

    await verifyGateEligibility({ ...input, forceRefresh: true });
    expect(loadAccount).toHaveBeenCalledTimes(2);
  });
});
