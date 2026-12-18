---
"stellar-hooks": minor
"@stellar-hooks/core": minor
---

feat: ordered Horizon and Soroban RPC fallback endpoints per network with cooldown-tracked failover — new `horizonFallbackUrls` / `sorobanRpcFallbackUrls` provider props and custom-config fields, `resolveEndpointList`, `createEndpointPool` / `getOrCreateEndpointPool`, and `withEndpointFailover` for advancing to the next endpoint on failure or timeout while temporarily avoiding failed ones (#1330)
