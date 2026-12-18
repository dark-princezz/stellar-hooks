/**
 * @file payout.test.ts
 * @description Unit tests for batch payout parsing, validation, and
 *   chunking helpers (#1334).
 * @package stellar-hooks
 * @license MIT
 */

import { describe, it, expect } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";
import {
  PAYOUT_MAX_OPERATIONS_PER_TX,
  chunkPayoutRecipients,
  parsePayoutBatch,
  totalPayoutAmount,
} from "./payout";

/** Deterministically derived, guaranteed-valid ed25519 public keys. */
const VALID_A = StrKey.encodeEd25519PublicKey(
  Uint8Array.from({ length: 32 }, (_, i) => i + 1),
);
const VALID_B = StrKey.encodeEd25519PublicKey(
  Uint8Array.from({ length: 32 }, (_, i) => 32 - i),
);

describe("parsePayoutBatch", () => {
  it("parses address,amount,memo CSV lines with optional memos", () => {
    const input = [
      `${VALID_A},10.5,june payout`,
      `${VALID_B},3`,
      `${VALID_A},0.0000001,`,
    ].join("\n");

    const { recipients, issues } = parsePayoutBatch(input);

    expect(issues).toEqual([]);
    expect(recipients).toEqual([
      { address: VALID_A, amount: "10.5", memo: "june payout", line: 1 },
      { address: VALID_B, amount: "3", line: 2 },
      { address: VALID_A, amount: "0.0000001", line: 3 },
    ]);
  });

  it("skips blank lines, comments, and a leading header row", () => {
    const input = [
      "address,amount,memo",
      "",
      "# internal note about payouts",
      `${VALID_A},1`,
    ].join("\n");

    const { recipients, issues } = parsePayoutBatch(input);
    expect(issues).toEqual([]);
    expect(recipients).toEqual([{ address: VALID_A, amount: "1", line: 4 }]);
  });

  it("handles CRLF line endings", () => {
    const input = `${VALID_A},2\r\n${VALID_B},4`;
    const { recipients, issues } = parsePayoutBatch(input);
    expect(issues).toEqual([]);
    expect(recipients).toHaveLength(2);
    expect(recipients[1]?.line).toBe(2);
  });

  it("reports invalid addresses without aborting the rest of the parse", () => {
    const input = [
      "NOTASTELLARADDRESS,10",
      `${VALID_A},10`,
    ].join("\n");

    const { recipients, issues } = parsePayoutBatch(input);
    expect(recipients).toEqual([{ address: VALID_A, amount: "10", line: 2 }]);
    expect(issues).toEqual([
      expect.objectContaining({ line: 1, message: expect.stringContaining("Invalid Stellar recipient address") }),
    ]);
  });

  it("rejects malformed amounts and records the offending line", () => {
    const input = [
      `${VALID_A},0`,
      `${VALID_A},-5`,
      `${VALID_A},1.12345678`,
      `${VALID_A},abc`,
      `${VALID_A},12.5`,
    ].join("\n");

    const { recipients, issues } = parsePayoutBatch(input);
    expect(recipients).toEqual([{ address: VALID_A, amount: "12.5", line: 5 }]);
    expect(issues.map((issue) => issue.line)).toEqual([1, 2, 3, 4]);
    expect(issues[2]?.message).toContain("at most 7 decimal places");
  });

  it("rejects rows with missing or extra columns", () => {
    const input = [
      `${VALID_A}`,
      `${VALID_A},1,extra,unexpected`,
    ].join("\n");

    const { recipients, issues } = parsePayoutBatch(input);
    expect(recipients).toEqual([]);
    expect(issues).toHaveLength(2);
    expect(issues[0]?.message).toContain("missing amount column");
    expect(issues[1]?.message).toContain("too many columns");
  });

  it("rejects memos longer than 28 bytes", () => {
    const longMemo = "x".repeat(29);
    const { recipients, issues } = parsePayoutBatch(`${VALID_A},1,${longMemo}`);
    expect(recipients).toEqual([]);
    expect(issues[0]?.message).toContain("29 bytes");
  });
});

describe("chunkPayoutRecipients", () => {
  const recipients = Array.from({ length: 7 }, (_, index) => ({
    address: VALID_A,
    amount: String(index + 1),
    line: index + 1,
  }));

  it("chunks recipients by the requested size", () => {
    const chunks = chunkPayoutRecipients(recipients, 3);
    expect(chunks.map((chunk) => chunk.length)).toEqual([3, 3, 1]);
    expect(chunks.flat()).toEqual(recipients);
  });

  it("defaults to the 100-operation transaction limit", () => {
    const many = Array.from({ length: 250 }, (_, index) => ({
      address: VALID_A,
      amount: "1",
      line: index + 1,
    }));
    const chunks = chunkPayoutRecipients(many);
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
  });

  it("clamps invalid chunk sizes into the supported range", () => {
    expect(chunkPayoutRecipients(recipients, 0).map((c) => c.length)).toEqual(
      Array.from({ length: 7 }, () => 1),
    );
    expect(chunkPayoutRecipients(recipients.slice(0, 2), 1000)).toHaveLength(1);
    expect(chunkPayoutRecipients(recipients.slice(0, 2), Number.NaN)).toHaveLength(1);
    expect(PAYOUT_MAX_OPERATIONS_PER_TX).toBe(100);
  });

  it("returns no chunks for empty input", () => {
    expect(chunkPayoutRecipients([])).toEqual([]);
  });
});

describe("totalPayoutAmount", () => {
  it("sums amounts exactly in stroop arithmetic", () => {
    const recipients = [
      { address: VALID_A, amount: "10.5", line: 1 },
      { address: VALID_B, amount: "0.0000001", line: 2 },
      { address: VALID_A, amount: "2", line: 3 },
    ];
    expect(totalPayoutAmount(recipients)).toBe("12.5000001");
  });

  it("returns zero for empty input", () => {
    expect(totalPayoutAmount([])).toBe("0.0000000");
  });
});
