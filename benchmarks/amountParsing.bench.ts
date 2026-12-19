/**
 * @file amountParsing.bench.ts
 * @description Vitest benchmarks for amount parsing and formatting hot-path helpers.
 * Issue: #1246 — Add a benchmark suite for core helpers using vitest bench
 */

import { bench, describe } from "vitest";
import { parseTokenAmount, formatTokenAmount } from "../src/utils/tokenAmount";
import { parseBalance } from "../src/utils";
import { formatAssetAmount } from "../src/utils/formatAmount";
import type { StellarBalance } from "../src/types";
import { unsafeAsAssetIssuer, unsafeAsWholeUnitAmount } from "../src/types";

const SAMPLE_BALANCE_NATIVE: StellarBalance = {
  assetType: "native",
  balance: unsafeAsWholeUnitAmount("1234567.8901234"),
  balanceFloat: 1234567.8901234,
  buyingLiabilities: unsafeAsWholeUnitAmount("0.0000000"),
  sellingLiabilities: unsafeAsWholeUnitAmount("10.5000000"),
  isNative: true,
};

const SAMPLE_BALANCE_USDC: StellarBalance = {
  assetType: "credit_alphanum4",
  assetCode: "USDC",
  assetIssuer: unsafeAsAssetIssuer(
    "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  ),
  balance: unsafeAsWholeUnitAmount("98765.4321000"),
  balanceFloat: 98765.4321,
  buyingLiabilities: unsafeAsWholeUnitAmount("0.0000000"),
  sellingLiabilities: unsafeAsWholeUnitAmount("0.0000000"),
  limit: unsafeAsWholeUnitAmount("1000000.0000000"),
  isNative: false,
};

describe("parseTokenAmount", () => {
  bench("7-decimal standard Stellar amount", () => {
    parseTokenAmount("12345.6789012", 7);
  });

  bench("integer amount (no fractional part)", () => {
    parseTokenAmount("500000", 7);
  });

  bench("negative amount with whitespace", () => {
    parseTokenAmount("  -42.125  ", 7);
  });

  bench("18-decimal high-precision amount", () => {
    parseTokenAmount("987654321.123456789012345678", 18);
  });
});

describe("formatTokenAmount", () => {
  bench("7-decimal stroops to decimal string", () => {
    formatTokenAmount(123_456_789_012n, 7);
  });

  bench("whole number with trailing zeros stripped", () => {
    formatTokenAmount(500_000_000_000n, 7);
  });

  bench("negative 18-decimal base units", () => {
    formatTokenAmount(-987_654_321_123_456_789_012_345_678n, 18);
  });

  bench("0-decimal integer token", () => {
    formatTokenAmount(42_000_000n, 0);
  });
});

describe("parseBalance", () => {
  bench("7-decimal Horizon balance string", () => {
    parseBalance("1234567.8901234");
  });

  bench("integer balance string", () => {
    parseBalance("10000");
  });

  bench("small fractional balance string", () => {
    parseBalance("0.0000001");
  });
});

describe("formatAssetAmount", () => {
  bench("en-US string with assetCode suffix", () => {
    formatAssetAmount("1234567.8901234", {
      locale: "en-US",
      assetCode: "XLM",
    });
  });

  bench("de-DE string with trimTrailingZeros", () => {
    formatAssetAmount("100.5000000", {
      locale: "de-DE",
      assetCode: "USDC",
      trimTrailingZeros: true,
    });
  });

  bench("StellarBalance native object", () => {
    formatAssetAmount(SAMPLE_BALANCE_NATIVE, { locale: "en-US" });
  });

  bench("StellarBalance credit asset compact notation", () => {
    formatAssetAmount(SAMPLE_BALANCE_USDC, {
      locale: "en-US",
      notation: "compact",
      maximumFractionDigits: 2,
    });
  });
});
