/**
 * @file coreHelpers.bench.ts
 * @description Vitest benchmarks for core validation, Horizon account parsing, and cache helpers.
 * Issue: #1246 — Add a benchmark suite for core helpers using vitest bench
 */

import { bench, describe } from "vitest";
import type { Horizon } from "@stellar/stellar-sdk";
import { validatePublicKey, validateContractId } from "../src/utils/validation";
import { parseAccountResponse, getCache, setCache } from "../src/utils";

const VALID_PUBLIC_KEY = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const VALID_CONTRACT_ID = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

const MOCK_ACCOUNT_RESPONSE = {
  account_id: VALID_PUBLIC_KEY,
  sequence: "1234567890",
  subentry_count: 4,
  num_sponsored: 0,
  num_sponsoring: 1,
  thresholds: {
    low_threshold: 1,
    med_threshold: 2,
    high_threshold: 3,
  },
  flags: {
    auth_required: false,
    auth_revocable: false,
    auth_immutable: false,
    auth_clawback_enabled: false,
  },
  balances: [
    {
      asset_type: "native",
      balance: "1523.4500000",
      buying_liabilities: "0.0000000",
      selling_liabilities: "10.0000000",
    },
    {
      asset_type: "credit_alphanum4",
      asset_code: "USDC",
      asset_issuer: VALID_PUBLIC_KEY,
      balance: "4200.1234567",
      buying_liabilities: "0.0000000",
      selling_liabilities: "0.0000000",
      limit: "922337203685.4775807",
    },
    {
      asset_type: "credit_alphanum12",
      asset_code: "LONGTOKEN",
      asset_issuer: VALID_PUBLIC_KEY,
      balance: "99.0000000",
      buying_liabilities: "0.0000000",
      selling_liabilities: "0.0000000",
      limit: "100000.0000000",
    },
  ],
} as unknown as Horizon.AccountResponse;

setCache("bench:account", MOCK_ACCOUNT_RESPONSE, 60_000);

describe("validation helpers", () => {
  bench("validatePublicKey (valid)", () => {
    validatePublicKey(VALID_PUBLIC_KEY);
  });

  bench("validateContractId (valid)", () => {
    validateContractId(VALID_CONTRACT_ID);
  });
});

describe("Horizon account response parsing", () => {
  bench("parseAccountResponse (3 balances)", () => {
    parseAccountResponse(MOCK_ACCOUNT_RESPONSE);
  });
});

describe("in-memory cache helpers", () => {
  bench("getCache hit", () => {
    getCache("bench:account");
  });

  bench("getCache miss", () => {
    getCache("bench:missing");
  });

  bench("setCache write", () => {
    setCache("bench:write", { balance: "100" }, 60_000);
  });
});
