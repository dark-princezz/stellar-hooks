# Server-side gate checks

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

A client-side check can be bypassed, so recheck holdings on your server before returning gated content.

```ts
import { verifyGateEligibility, createGateCache, type GateEligibilityResult } from "stellar-hooks";

// Reuse recent results for 60 seconds instead of calling Horizon on every request.
const cache = createGateCache<GateEligibilityResult>({ ttlMs: 60_000 });

export async function GET(request: Request) {
  const publicKey = new URL(request.url).searchParams.get("account")!;
  const result = await verifyGateEligibility({
    publicKey,
    asset: { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
    minAmount: "10",
    config: { horizonUrl: "https://horizon.stellar.org" },
    cache,
  });
  if (!result.eligible) return new Response("Forbidden", { status: 403 });
  return new Response("ok");
}
```

`result.reason` is one of `ok`, `insufficient`, `no-balance` or `account-not-found`. `result.cached` tells you
whether the answer came from the cache.

## Freshness window

`createGateCache({ ttlMs })` sets how long a result stays fresh (default 30 seconds). Older entries are ignored.
`ttlMs: 0` turns caching off. Pass `forceRefresh: true` to `verifyGateEligibility` to skip the cache read for one call.
Choose a short window for high-value content: a holder who sells can keep access until the entry expires.
