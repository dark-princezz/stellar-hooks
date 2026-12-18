import { Keypair, hash } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  SEP53_MESSAGE_PREFIX,
  messageSigningPayload,
  verifyMessage,
} from "./verifyMessage";

const keypair = Keypair.random();
const otherKeypair = Keypair.random();
const MESSAGE = "Sign in to stellar-hooks";

function sep53Signature(message = MESSAGE, signer = keypair): string {
  return signer.sign(messageSigningPayload(message)).toString("base64");
}

describe("messageSigningPayload", () => {
  it("prefixes and hashes messages for SEP-53", () => {
    const payload = messageSigningPayload(MESSAGE);
    expect(payload).toHaveLength(32);
    expect(payload.equals(hash(Buffer.from(`${SEP53_MESSAGE_PREFIX}${MESSAGE}`, "utf8")))).toBe(true);
  });

  it("returns the raw UTF-8 bytes for the raw scheme", () => {
    expect(messageSigningPayload(MESSAGE, "raw").toString("utf8")).toBe(MESSAGE);
  });
});

describe("verifyMessage", () => {
  it("verifies a SEP-53 signature by default", () => {
    expect(verifyMessage(keypair.publicKey(), MESSAGE, sep53Signature())).toBe(true);
  });

  it("accepts Uint8Array messages", () => {
    const bytes = new TextEncoder().encode(MESSAGE);
    expect(verifyMessage(keypair.publicKey(), bytes, sep53Signature())).toBe(true);
  });

  it("rejects a signature from another account", () => {
    expect(verifyMessage(keypair.publicKey(), MESSAGE, sep53Signature(MESSAGE, otherKeypair))).toBe(false);
  });

  it("rejects a signature for a different message", () => {
    expect(verifyMessage(keypair.publicKey(), "another message", sep53Signature())).toBe(false);
  });

  it("verifies raw signatures when requested", () => {
    const signature = keypair.sign(Buffer.from(MESSAGE, "utf8")).toString("base64");
    expect(verifyMessage(keypair.publicKey(), MESSAGE, signature, { scheme: "raw" })).toBe(true);
    expect(verifyMessage(keypair.publicKey(), MESSAGE, signature)).toBe(false);
  });

  it("supports hex-encoded signatures", () => {
    const signature = keypair.sign(messageSigningPayload(MESSAGE)).toString("hex");
    expect(verifyMessage(keypair.publicKey(), MESSAGE, signature, { signatureFormat: "hex" })).toBe(true);
  });

  it("returns false for malformed inputs instead of throwing", () => {
    expect(verifyMessage(keypair.publicKey(), MESSAGE, "not-a-signature")).toBe(false);
    expect(verifyMessage(keypair.publicKey(), MESSAGE, "00".repeat(63), { signatureFormat: "hex" })).toBe(false);
    expect(verifyMessage(keypair.publicKey(), MESSAGE, "zz".repeat(64), { signatureFormat: "hex" })).toBe(false);
    expect(verifyMessage("not-a-public-key", MESSAGE, sep53Signature())).toBe(false);
  });
});
