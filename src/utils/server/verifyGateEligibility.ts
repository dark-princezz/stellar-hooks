/**
 * @file verifyGateEligibility.ts
 * @description Server-side helper that rechecks asset holdings so access decisions are not made on
 *              client-side checks alone. Reads the account from Horizon; no wallet or React needed.
 * @package stellar-hooks
 * @license MIT
 */

import { createHorizonServer, type HorizonServerConfig } from "../serverFactory";
import { validatePublicKey } from "../validation";
import { createGateCache, type GateCache } from "../gateCache";

/** Asset to check: native XLM or an issued asset. */
export type GateAsset = "native" | { code: string; issuer: string };

export type GateReason = "ok" | "insufficient" | "no-balance" | "account-not-found";

export interface GateEligibilityResult {
  /** True when the account holds at least `minAmount` of the asset. */
  eligible: boolean;
  reason: GateReason;
  /** Balance found on the account ("0" when absent). */
  balance: string;
  /** The required minimum, as passed in. */
  required: string;
  /** True when this result came from the cache instead of Horizon. */
  cached: boolean;
  /** Epoch ms when the underlying Horizon read happened. */
  checkedAt: number;
}

export interface VerifyGateEligibilityInput {
  /** Account to check (G...). */
  publicKey: string;
  asset: GateAsset;
  /** Minimum holding required, in whole units (e.g. "10" or "0.5"). Default: "0.0000001" (any holding). */
  minAmount?: string;
  /** Horizon connection details, e.g. a `StellarConfig` or `{ horizonUrl }`. */
  config: HorizonServerConfig;
  /**
   * Optional result cache created with `createGateCache()`. Entries older than the cache's
   * `ttlMs` are ignored, so decisions are never based on stale holdings.
   */
  cache?: GateCache<GateEligibilityResult>;
  /** Skip the cache read for this call (the fresh result is still written back). */
  forceRefresh?: boolean;
}

const STROOPS = 10_000_000n;

/** Parse a whole-unit decimal string (up to 7 places) into stroops. Throws on malformed input. */
function toStroops(value: string, label: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(value.trim());
  if (!match) throw new Error(`Invalid ${label}: "${value}" is not a non-negative amount with up to 7 decimals`);
  const whole = BigInt(match[1]!);
  const fraction = BigInt((match[2] ?? "").padEnd(7, "0") || "0");
  return whole * STROOPS + fraction;
}

function cacheKey(publicKey: string, asset: GateAsset, minAmount: string): string {
  const assetKey = asset === "native" ? "native" : `${asset.code}:${asset.issuer}`;
  return `${publicKey}|${assetKey}|${minAmount}`;
}

interface HorizonBalanceLine {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
}

/**
 * Recheck on the server that `publicKey` holds at least `minAmount` of `asset`.
 *
 * Use this in API routes / middleware before returning gated content; a client-side
 * `useTokenGate` result can be spoofed and must not be the only check.
 *
 * @example
 * ```ts
 * const cache = createGateCache<GateEligibilityResult>({ ttlMs: 60_000 });
 * const result = await verifyGateEligibility({
 *   publicKey,
 *   asset: { code: "USDC", issuer: ISSUER },
 *   minAmount: "10",
 *   config: { horizonUrl: "https://horizon.stellar.org" },
 *   cache,
 * });
 * if (!result.eligible) return new Response("Forbidden", { status: 403 });
 * ```
 */
export async function verifyGateEligibility(input: VerifyGateEligibilityInput): Promise<GateEligibilityResult> {
  const { publicKey, asset, config, cache, forceRefresh = false } = input;
  const minAmount = input.minAmount ?? "0.0000001";

  validatePublicKey(publicKey);
  const required = toStroops(minAmount, "minAmount");

  const key = cacheKey(publicKey, asset, minAmount);
  if (cache && !forceRefresh) {
    const hit = cache.get(key);
    if (hit) return { ...hit, cached: true };
  }

  const checkedAt = Date.now();
  let balances: HorizonBalanceLine[] = [];
  let accountFound = true;
  try {
    const server = createHorizonServer(config);
    const account = await server.loadAccount(publicKey);
    balances = account.balances as unknown as HorizonBalanceLine[];
  } catch (error) {
    const status = (error as { response?: { status?: number } } | undefined)?.response?.status;
    if (status !== 404) throw error;
    accountFound = false;
  }

  const line = balances.find((b) =>
    asset === "native"
      ? b.asset_type === "native"
      : b.asset_code === asset.code && b.asset_issuer === asset.issuer
  );

  const balance = line?.balance ?? "0";
  let reason: GateReason;
  let eligible = false;
  if (!accountFound) {
    reason = "account-not-found";
  } else if (!line) {
    reason = "no-balance";
  } else if (toStroops(balance, "balance") >= required) {
    reason = "ok";
    eligible = true;
  } else {
    reason = "insufficient";
  }

  const result: GateEligibilityResult = {
    eligible,
    reason,
    balance,
    required: minAmount,
    cached: false,
    checkedAt,
  };
  cache?.set(key, result);
  return result;
}
