/**
 * @file payout.ts
 * @description Parsing, validation, and chunking helpers for batch recipient
 *   payouts (`address,amount,memo` CSV or newline input) used by the batch
 *   payout example (#1334).
 * @package stellar-hooks
 * @license MIT
 */

import { StrKey } from "@stellar/stellar-sdk";

/** A single validated payout recipient parsed from batch input. */
export interface PayoutRecipient {
  /** Destination Stellar address (G...). */
  address: string;
  /** Payment amount as a whole-unit decimal string (up to 7 decimals). */
  amount: string;
  /** Optional memo text (max 28 bytes, matching `Memo.text`). */
  memo?: string;
  /** 1-based source line number, for status-table correlation. */
  line: number;
}

/** A per-line parse or validation problem. */
export interface PayoutParseIssue {
  /** 1-based line number the issue was found on. */
  line: number;
  /** Human-readable description of the problem. */
  message: string;
  /** The raw line as it appeared in the input. */
  raw: string;
}

/** Result of parsing a batch payout input. */
export interface PayoutParseResult {
  /** Validated recipients, in input order. */
  recipients: PayoutRecipient[];
  /** Per-line issues; parsing continues past invalid lines. */
  issues: PayoutParseIssue[];
}

/**
 * Maximum operations per transaction chunk. Stellar caps a transaction at 100
 * operations, so batch submissions are chunked to this size by default.
 */
export const PAYOUT_MAX_OPERATIONS_PER_TX = 100;

const AMOUNT_PATTERN = /^\d{1,7}(?:\.\d{1,7})?$/;
const MEMO_MAX_BYTES = 28;

function isValidAmount(value: string): boolean {
  if (!AMOUNT_PATTERN.test(value)) return false;
  // Reject zero and all-zero decimals ("0", "0.0000000").
  return /[1-9]/.test(value);
}

function isHeaderLine(fields: string[]): boolean {
  const first = (fields[0] ?? "").trim().toLowerCase();
  return first === "address" || first === "recipient";
}

/**
 * Parse batch payout input in `address,amount,memo` form.
 *
 * Accepts CSV (comma-separated) or newline-separated input; memo is optional
 * and extra columns beyond the third are rejected. Blank lines and `#` comments
 * are skipped, and a leading `address,amount,memo` header row is ignored.
 * Invalid lines are reported in `issues` without aborting the whole parse.
 *
 * @example
 * ```ts
 * const { recipients, issues } = parsePayoutBatch(
 *   "GAAA...,10.5,june payout\nGCCC...,3",
 * );
 * ```
 */
export function parsePayoutBatch(input: string): PayoutParseResult {
  const recipients: PayoutRecipient[] = [];
  const issues: PayoutParseIssue[] = [];

  const lines = input.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const lineNumber = index + 1;

    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;

    const fields = trimmed.split(",").map((field) => field.trim());
    if (isHeaderLine(fields)) continue;

    const rawIssue = (message: string) =>
      issues.push({ line: lineNumber, message, raw: trimmed });

    if (fields.length < 2) {
      rawIssue("Expected `address,amount[,memo]` — missing amount column.");
      continue;
    }
    if (fields.length > 3) {
      rawIssue("Expected `address,amount[,memo]` — too many columns.");
      continue;
    }

    const [address, amount, memo] = fields as [string, string, string | undefined];

    if (!StrKey.isValidEd25519PublicKey(address)) {
      rawIssue(`Invalid Stellar recipient address: "${address}".`);
      continue;
    }
    if (!isValidAmount(amount)) {
      rawIssue(`Invalid amount: "${amount}" — use a positive decimal with at most 7 decimal places.`);
      continue;
    }
    if (memo !== undefined && memo !== "") {
      const byteLength = new TextEncoder().encode(memo).length;
      if (byteLength > MEMO_MAX_BYTES) {
        rawIssue(`Memo is ${byteLength} bytes; text memos are limited to ${MEMO_MAX_BYTES} bytes.`);
        continue;
      }
    }

    recipients.push({
      address,
      amount,
      ...(memo !== undefined && memo !== "" ? { memo } : {}),
      line: lineNumber,
    });
  }

  return { recipients, issues };
}

/**
 * Split validated recipients into transaction-sized chunks.
 *
 * Each chunk is intended to be submitted as a single multi-operation
 * transaction. `chunkSize` defaults to {@link PAYOUT_MAX_OPERATIONS_PER_TX}
 * and is clamped to `[1, PAYOUT_MAX_OPERATIONS_PER_TX]`.
 *
 * @example
 * ```ts
 * const chunks = chunkPayoutRecipients(recipients, 50);
 * ```
 */
export function chunkPayoutRecipients(
  recipients: readonly PayoutRecipient[],
  chunkSize: number = PAYOUT_MAX_OPERATIONS_PER_TX,
): PayoutRecipient[][] {
  const size = Number.isFinite(chunkSize)
    ? Math.min(Math.max(Math.trunc(chunkSize), 1), PAYOUT_MAX_OPERATIONS_PER_TX)
    : PAYOUT_MAX_OPERATIONS_PER_TX;

  const chunks: PayoutRecipient[][] = [];
  for (let index = 0; index < recipients.length; index += size) {
    chunks.push(recipients.slice(index, index + size));
  }
  return chunks;
}

/**
 * Sum payout amounts across recipients in exact stroop arithmetic and return
 * the total as a whole-unit decimal string.
 *
 * @example
 * ```ts
 * totalPayoutAmount(recipients); // "13.5000000"
 * ```
 */
export function totalPayoutAmount(recipients: readonly PayoutRecipient[]): string {
  const STROOPS_PER_UNIT = 10_000_000n;
  let totalStroops = 0n;
  for (const recipient of recipients) {
    const [whole = "0", fraction = ""] = recipient.amount.split(".");
    const paddedFraction = fraction.padEnd(7, "0").slice(0, 7);
    totalStroops +=
      BigInt(whole || "0") * STROOPS_PER_UNIT + BigInt(paddedFraction || "0");
  }

  const wholePart = totalStroops / STROOPS_PER_UNIT;
  const fractionPart = totalStroops % STROOPS_PER_UNIT;
  return `${wholePart}.${fractionPart.toString().padStart(7, "0")}`;
}
