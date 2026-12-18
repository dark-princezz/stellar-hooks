# Custom Headers & API Keys for Private RPC Providers

> **Last verified:** stellar-hooks v0.2.0 (2026-12-18)

Many hosted Soroban RPC and Horizon providers need authentication: an `Authorization` header, an `x-api-key` header, or a session token. `stellar-hooks` can attach custom headers to every request it makes to a given endpoint.

::: danger Don't ship private API keys to browsers
Everything in a browser bundle, `localStorage` or a header set from JavaScript is **readable by every user**: DevTools → Network shows it in plain text. A private provider key in a client app will be copied and used against your quota or billing. Use the [backend proxy pattern](#production-backend-proxy) below. Only use `rpcHeaders` directly with:

- **publishable / domain-restricted** keys the provider designed for browsers,
- **short-lived, per-user tokens** issued by *your* backend (for example a session JWT for your proxy),
- local development and server-side rendering (Node), where the code never reaches a browser.
:::

## Configuring headers

```tsx
import { StellarProvider } from "stellar-hooks";

<StellarProvider
  network="mainnet"
  rpcHeaders={{ "x-api-key": import.meta.env.VITE_PUBLISHABLE_RPC_KEY }}
  horizonHeaders={{ "x-api-key": import.meta.env.VITE_PUBLISHABLE_HORIZON_KEY }}
>
  <App />
</StellarProvider>
```

The same fields work on `StellarHooksProvider` and inside `customConfig` for a custom network:

```tsx
<StellarProvider
  network="custom"
  customConfig={{
    network: "custom",
    horizonUrl: "https://horizon.example.com",
    sorobanRpcUrl: "https://api.example.com/stellar-rpc", // your proxy
    networkPassphrase: "Public Global Stellar Network ; September 2015",
    rpcHeaders: { Authorization: `Bearer ${sessionToken}` },
  }}
>
```

### Short-lived tokens: header factories

Pass a **synchronous function** to compute headers when each request is sent. This suits session tokens that your app refreshes in the background:

```tsx
const tokenRef = useRef<string | null>(null); // refreshed elsewhere
const rpcHeaders = useCallback(
  () => (tokenRef.current ? { Authorization: `Bearer ${tokenRef.current}` } : {}),
  [],
);

<StellarProvider network="mainnet" rpcHeaders={rpcHeaders}>…</StellarProvider>
```

Memoize factories with `useCallback`, because a new function identity re-configures the provider. Static objects may be passed inline: they are compared by content (values are hashed, never stored in clear).

### Using headers outside hooks

```ts
import { createRpcServer, createHorizonServer } from "stellar-hooks";

const rpcServer = createRpcServer({ sorobanRpcUrl, rpcHeaders: { "x-api-key": key } });
const horizon = createHorizonServer({ horizonUrl, horizonHeaders: { "x-api-key": key } });
```

`useSorobanServer()` and `useHorizonServer()` return servers configured the same way.

## Behaviour and guarantees

| Guarantee | Details |
|---|---|
| **Scoped to one endpoint** | Headers are only attached to requests whose URL belongs to the configured endpoint (matched at a path boundary). Requests to any other RPC/Horizon URL never carry them, including look-alikes such as `rpc.example.com.evil.io` or `/v10` vs `/v1`. |
| **`Content-Type` is protected** | Soroban RPC always gets `Content-Type: application/json`. Custom `Content-Type`, `Content-Length` and `Host` headers are ignored, case-insensitively. Other defaults, such as the SDK's `X-Client-Name`, are preserved. |
| **Validated** | Header names must be valid HTTP tokens. Values containing CR/LF/NUL (header injection) are rejected, as are headers browsers forbid scripts to set (`Cookie`, `Origin`, …). Errors name the header, never its value. |
| **Never persisted** | `switchNetwork("custom", config)` stores the custom URLs in storage but **strips** `rpcHeaders`/`horizonHeaders`. |
| **Redacted in logs** | Debug logs (`enableDebugLogging()`) replace `Authorization`, `Proxy-Authorization`, `*api-key*`, `*token*`, `*secret*`, `*session*` and similar values with `[REDACTED]`. Use `redactHeaders()` / `redactSensitiveValues()` in your own diagnostics. |
| **Fresh tokens** | Factories run on every request, so rotated tokens apply immediately. |

::: info Why not pass `headers` straight to the SDK?
In `@stellar/stellar-sdk` v13, `new rpc.Server(url, { headers })` and `new Horizon.Server(url, { headers })` add a **global**, never-removed interceptor to the SDK's shared HTTP client. The headers then leak to every other endpoint, and each construction adds another interceptor. `stellar-hooks` installs a single interceptor per client and looks headers up per request URL instead. Avoid mixing the two approaches in the same app.
:::

**Limitations**

- Horizon **streaming** (`useHorizonStream`, `.stream()`) uses `EventSource`, which cannot send custom headers. Use a proxy that authenticates by cookie or URL-scoped session, or poll instead.
- Factories must be synchronous. Fetch or refresh tokens ahead of time and read them from a ref.
- Browsers send a CORS preflight for custom headers. Your provider or proxy must allow them in `Access-Control-Allow-Headers`.

## Production: backend proxy

Keep the provider key on a server you control, and point the app at the proxy:

```
Browser (stellar-hooks) ──► https://app.example.com/api/stellar-rpc ──► https://provider.example/rpc
                            adds x-api-key from server env              (key never leaves the server)
                            + auth, rate limiting, method allow-list
```

A minimal proxy (Node 22+, framework-agnostic `Request → Response` handler; it works as a Next.js route handler, a Hono/Express adapter, or a serverless function):

```ts
// api/stellar-rpc.ts — server only
const UPSTREAM = process.env.STELLAR_RPC_UPSTREAM!;   // e.g. https://provider.example/rpc
const API_KEY = process.env.STELLAR_RPC_API_KEY!;     // never exposed to the client

// Only forward the JSON-RPC methods your app actually uses.
const ALLOWED_METHODS = new Set([
  "getHealth", "getLatestLedger", "getNetwork", "getLedgerEntries",
  "simulateTransaction", "sendTransaction", "getTransaction", "getEvents", "getFeeStats",
]);

export async function POST(request: Request): Promise<Response> {
  // 1. Authenticate your own user/session here (cookie, JWT, …) and rate-limit.

  // 2. Validate the body: small, JSON-RPC 2.0, allow-listed method (no batch requests).
  const text = await request.text();
  if (text.length > 256 * 1024) return new Response("Payload too large", { status: 413 });
  let body: { jsonrpc?: string; method?: string };
  try {
    body = JSON.parse(text);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (Array.isArray(body) || body.jsonrpc !== "2.0" || !ALLOWED_METHODS.has(String(body.method))) {
    return new Response("Method not allowed", { status: 403 });
  }

  // 3. Forward with the secret. Don't forward client headers blindly.
  const upstream = await fetch(UPSTREAM, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": API_KEY },
    body: text,
    signal: AbortSignal.timeout(30_000),
  });

  // 4. Return only the body and status; never echo upstream auth headers back.
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
```

Then configure the app with the proxy URL and, if needed, *your* session token (not the provider key):

```tsx
<StellarProvider
  network="custom"
  customConfig={{
    network: "custom",
    horizonUrl: "https://horizon.stellar.org",
    sorobanRpcUrl: "https://app.example.com/api/stellar-rpc",
    networkPassphrase: "Public Global Stellar Network ; September 2015",
  }}
>
```

Proxy hardening checklist:

- [ ] Provider key read from server environment variables only. Never prefix it with `VITE_` / `NEXT_PUBLIC_`.
- [ ] Authenticate callers (session cookie or your own JWT) and rate-limit per user/IP.
- [ ] Allow-list JSON-RPC methods; reject batches and oversized bodies.
- [ ] Set a request timeout; don't forward client `Authorization`/`Cookie` upstream.
- [ ] Restrict CORS to your app's origin.
- [ ] Log method names and status codes, never request headers or the key.

For Horizon, proxy `GET` paths the same way: allow-list path prefixes such as `/accounts/`, `/transactions`, `/claimable_balances` and `/ledgers`, and add the key server-side.

## API reference

| Export | Description |
|---|---|
| `rpcHeaders` / `horizonHeaders` (provider props and `CustomNetworkConfig`) | `Record<string, string>` or `() => Record<string, string>` |
| `createRpcServer(config, extra?)` / `createHorizonServer(config, extra?)` | Create a server whose requests carry the endpoint's headers |
| `registerEndpointHeaders(kind, url, headers?)` / `clearEndpointHeaders()` | Low-level registry (omit `headers` to unregister) |
| `buildRpcRequestHeaders(headers)` / `buildHorizonRequestHeaders(headers)` | Final merged header set, or `null` when no custom headers are configured |
| `mergeRpcHeaders(defaults, custom)` | Case-insensitive merge that protects `Content-Type` |
| `resolveRpcHeaders(headers)` | Resolve a map/factory and validate it; throws `RpcHeaderConfigError` |
| `redactHeaders(headers)` / `redactSensitiveValues(value)` / `isSensitiveHeader(name)` | Redaction helpers for logs and diagnostics |

See also: [RPC Endpoint Configuration](./rpc-endpoint-configuration.md).
