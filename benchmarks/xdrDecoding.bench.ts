/**
 * @file xdrDecoding.bench.ts
 * @description Vitest benchmarks for XDR decoding, type detection, and formatting helpers.
 * Issue: #1246 — Add a benchmark suite for core helpers using vitest bench
 */

import { bench, describe } from "vitest";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import { decodeXdr, detectXdrType, formatXdrResult } from "../src/utils/xdr";

// Pre-build deterministic XDR fixtures outside benchmark loops so only decoding is measured.
const SOURCE_KP = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
const DEST_KP = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));

const SINGLE_PAYMENT_TX_XDR = new TransactionBuilder(
  new Account(SOURCE_KP.publicKey(), "100"),
  {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  },
)
  .addOperation(
    Operation.payment({
      destination: DEST_KP.publicKey(),
      asset: Asset.native(),
      amount: "25.5000000",
    }),
  )
  .setTimeout(30)
  .build()
  .toXDR();

const MULTI_OP_TX_XDR = (() => {
  const builder = new TransactionBuilder(
    new Account(SOURCE_KP.publicKey(), "101"),
    {
      fee: "500",
      networkPassphrase: Networks.TESTNET,
    },
  );
  for (let i = 0; i < 5; i++) {
    builder.addOperation(
      Operation.payment({
        destination: DEST_KP.publicKey(),
        asset: Asset.native(),
        amount: `${i + 1}.0000000`,
      }),
    );
  }
  return builder.setTimeout(60).build().toXDR();
})();

const PRIMITIVE_SCVAL_XDR = nativeToScVal("hello-stellar", { type: "string" }).toXDR("base64");

const COMPLEX_SCVAL_XDR = nativeToScVal({
  sender: SOURCE_KP.publicKey(),
  recipient: DEST_KP.publicKey(),
  amount: 123_456_789n,
  tags: ["swap", "soroban", "benchmark"],
  active: true,
}).toXDR("base64");

const DECODED_TX_RESULT = decodeXdr(SINGLE_PAYMENT_TX_XDR, "transaction");
const DECODED_SCVAL_RESULT = decodeXdr(COMPLEX_SCVAL_XDR, "scval");

describe("decodeXdr", () => {
  bench("TransactionEnvelope (single op, explicit type)", () => {
    decodeXdr(SINGLE_PAYMENT_TX_XDR, "transaction");
  });

  bench("TransactionEnvelope (single op, auto-detect)", () => {
    decodeXdr(SINGLE_PAYMENT_TX_XDR);
  });

  bench("TransactionEnvelope (5 ops, explicit type)", () => {
    decodeXdr(MULTI_OP_TX_XDR, "transaction");
  });

  bench("ScVal primitive string (explicit type)", () => {
    decodeXdr(PRIMITIVE_SCVAL_XDR, "scval");
  });

  bench("ScVal complex map (explicit type)", () => {
    decodeXdr(COMPLEX_SCVAL_XDR, "scval");
  });

  bench("ScVal complex map (auto-detect fallback)", () => {
    decodeXdr(COMPLEX_SCVAL_XDR);
  });

  bench("invalid XDR string (error path)", () => {
    decodeXdr("not-valid-base64-xdr!!!");
  });
});

describe("detectXdrType", () => {
  bench("detect TransactionEnvelope", () => {
    detectXdrType(SINGLE_PAYMENT_TX_XDR);
  });

  bench("detect ScVal", () => {
    detectXdrType(COMPLEX_SCVAL_XDR);
  });

  bench("detect unknown / invalid", () => {
    detectXdrType("invalid-xdr");
  });
});

describe("formatXdrResult", () => {
  bench("format decoded TransactionEnvelope", () => {
    formatXdrResult(DECODED_TX_RESULT);
  });

  bench("format decoded complex ScVal", () => {
    formatXdrResult(DECODED_SCVAL_RESULT);
  });
});
