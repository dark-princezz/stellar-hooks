import { describe, expect, it } from "vitest";
import {
  freighterKeys,
  ledgerEntryKeys,
  stellarAccountKeys,
  stellarBalanceKeys,
  stellarKeys,
} from "../queryKeys";

const PUBLIC_KEY = "GBRPYHIL2CI3WHZDTOOQFC6EB4PSJ2BUMTOJ4ONKJMK646ARTICONX2";
const HORIZON = "https://horizon-testnet.stellar.org";
const RPC = "https://soroban-testnet.stellar.org";

describe("query key factories", () => {
  it("builds stable account keys with invalidation prefixes", () => {
    expect(stellarAccountKeys.all).toEqual(["stellarAccount"]);
    expect(stellarAccountKeys.detail(PUBLIC_KEY, HORIZON)).toEqual([
      "stellarAccount",
      PUBLIC_KEY,
      HORIZON,
    ]);
    expect(stellarAccountKeys.detail(PUBLIC_KEY, HORIZON).slice(0, 2)).toEqual(
      stellarAccountKeys.byAccount(PUBLIC_KEY),
    );
  });

  it("includes balance filters in the detail key", () => {
    expect(stellarBalanceKeys.all).toEqual(["stellarBalance"]);
    expect(stellarBalanceKeys.detail(PUBLIC_KEY, HORIZON, "USDC", "GISSUER")).toEqual([
      "stellarBalance",
      PUBLIC_KEY,
      HORIZON,
      "USDC",
      "GISSUER",
    ]);
    expect(stellarBalanceKeys.byAccount(PUBLIC_KEY)).toEqual(["stellarBalance", PUBLIC_KEY]);
  });

  it("builds ledger entry and freighter keys", () => {
    expect(ledgerEntryKeys.detail("AAAA", RPC)).toEqual(["ledgerEntry", "AAAA", RPC]);
    expect(freighterKeys.connect()).toEqual(["freighter", "connect"]);
    expect(freighterKeys.connect().slice(0, 1)).toEqual(freighterKeys.all);
  });

  it("groups every factory under stellarKeys", () => {
    expect(stellarKeys).toMatchObject({
      account: stellarAccountKeys,
      balance: stellarBalanceKeys,
      ledgerEntry: ledgerEntryKeys,
      freighter: freighterKeys,
    });
  });
});
