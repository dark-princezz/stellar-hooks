/**
 * @file verifyMessage.ts
 * @description Verify a wallet-signed message against a Stellar public key.
 * @package stellar-hooks
 * @license MIT
 */

import { Keypair, hash } from "@stellar/stellar-sdk";

/**
 * Prefix defined by SEP-53. Wallets that follow the standard (Freighter, for
 * example) sign `SEP53_MESSAGE_PREFIX + message` rather than the raw message.
 */
export const SEP53_MESSAGE_PREFIX = "Stellar Signed Message:\n";

/** Encoding of the signature returned by the wallet. @default "base64" */
export type VerifyMessageSignatureFormat = "base64" | "hex";

/**
 * How the signed payload is derived from the message.
 *
 * - `"sep53"` — hash of `SEP53_MESSAGE_PREFIX + message` (SEP-53 wallets).
 * - `"raw"` — the UTF-8 message bytes signed directly (some wallets and
 *   hardware signers).
 *
 * @default "sep53"
 */
export type VerifyMessageScheme = "sep53" | "raw";

export interface VerifyMessageOptions {
  /** Signature encoding. @default "base64" */
  signatureFormat?: VerifyMessageSignatureFormat;
  /** Payload scheme. @default "sep53" */
  scheme?: VerifyMessageScheme;
}

/** The payload a wallet signs for a message under the given scheme. */
export function messageSigningPayload(
  message: string | Uint8Array,
  scheme: VerifyMessageScheme = "sep53",
): Buffer {
  const bytes = typeof message === "string" ? Buffer.from(message, "utf8") : Buffer.from(message);
  if (scheme === "raw") return bytes;
  return hash(Buffer.concat([Buffer.from(SEP53_MESSAGE_PREFIX, "utf8"), bytes]));
}

function decodeSignature(signature: string, format: VerifyMessageSignatureFormat): Buffer | null {
  if (format === "hex") {
    if (!/^[0-9a-f]+$/i.test(signature) || signature.length !== 128) return null;
    return Buffer.from(signature, "hex");
  }
  const bytes = Buffer.from(signature, "base64");
  // Node's base64 decoder silently ignores invalid characters, so round-trip
  // to reject malformed input instead of verifying truncated bytes.
  if (
    bytes.length !== 64 ||
    bytes.toString("base64").replace(/=+$/, "") !== signature.replace(/=+$/, "")
  ) {
    return null;
  }
  return bytes;
}

/**
 * Check that `signature` was produced by the account that owns `publicKey` for
 * `message`. Returns `false` (rather than throwing) for malformed keys,
 * signatures, or encodings, so it is safe to call with untrusted input.
 *
 * @example
 * ```ts
 * const signature = await signMessage("Sign in to example.com");
 * const isValid = verifyMessage(publicKey, "Sign in to example.com", signature);
 * ```
 *
 * @param publicKey - Stellar account public key (`G...`).
 * @param message - The message that was signed.
 * @param signature - Signature returned by the wallet.
 * @param options - Signature encoding and signing scheme.
 */
export function verifyMessage(
  publicKey: string,
  message: string | Uint8Array,
  signature: string,
  options: VerifyMessageOptions = {},
): boolean {
  const { signatureFormat = "base64", scheme = "sep53" } = options;
  const signatureBytes = decodeSignature(signature, signatureFormat);
  if (!signatureBytes) return false;

  try {
    const keypair = Keypair.fromPublicKey(publicKey);
    return keypair.verify(messageSigningPayload(message, scheme), signatureBytes);
  } catch {
    return false;
  }
}
