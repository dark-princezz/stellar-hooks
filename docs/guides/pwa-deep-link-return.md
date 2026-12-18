# Wallet Deep-Link Returns in Installed PWAs

> **Last verified:** stellar-hooks v0.2.0 (2026-12-18)

When your app is installed as a PWA (`display-mode: standalone`) and sends the user to a mobile wallet app to sign (via SEP-7, LOBSTR or a custom scheme), the trip back is fragile:

- The OS may **kill and relaunch** the PWA at its `start_url`, wiping React state.
- The wallet may open the callback URL in the **browser** instead of the PWA. On iOS a standalone PWA cannot be targeted by URL, and its storage is separate from Safari's.
- Reloads and back-navigation can **replay** a callback URL.

`useStandaloneDeepLinkReturn` persists what you need before leaving and restores it exactly once when the user comes back.

## Usage

```tsx
import { useStandaloneDeepLinkReturn, useWalletDeepLink } from "stellar-hooks";

interface PendingSend { xdr: string; destination: string; amount: string }

function SendScreen() {
  const { buildLink } = useWalletDeepLink({ wallet: "lobstr" });
  const { openWallet, prepareRedirect, result, restoredState, isStandalone } =
    useStandaloneDeepLinkReturn<PendingSend>({
      onRestore: (r) => navigate(r.returnPath ?? "/send"),
    });

  function signInWallet(pending: PendingSend) {
    // 1. Save state and get a return URL carrying a one-time id.
    const { returnUrl } = prepareRedirect(pending, { returnPath: "/send?step=confirm" });
    // 2. Hand the return URL to the wallet and leave.
    window.location.href = buildLink({ type: "tx", xdr: pending.xdr, callback: returnUrl });
    // (or: openWallet(link, pending, { returnPath }) does both steps)
  }

  if (result.status === "restored") {
    // The wallet returned with callback params.
    if (result.payload.status === "cancelled") return <Cancelled state={restoredState!} />;
    if (result.payload.signedXdr) return <Submit xdr={result.payload.signedXdr} />;
    if (result.payload.txHash) return <TrackTx hash={result.payload.txHash} />;
  }
  if (result.status === "resumed") {
    // Back in the app without a callback (typical on iOS): the outcome is unknown.
    // Check the network for the transaction instead of assuming success or failure.
    return <PollForTransaction xdr={restoredState!.xdr} />;
  }
  if (result.status === "expired") return <p>That signing request expired. Please try again.</p>;
  if (result.status === "invalid") return <p>We couldn't read the wallet's response. Please try again.</p>;
  return <SendForm onSubmit={signInWallet} />;
}
```

## When it checks

The hook calls `consumeDeepLinkReturn()` on mount, when the document becomes **visible** again, and on bfcache `pageshow`. This covers:

| Scenario | Result |
|---|---|
| Wallet relaunches the PWA with `?sh_return=1&sh_rid=<id>&…` | `restored` with the parsed callback `payload` |
| User switches back to the PWA manually (no callback params) | `resumed` (standalone only) |
| Callback for an older or forged id | `invalid` (`id-mismatch`); the pending state is discarded |
| Malformed params (bad XDR, hash, status, key, id) | `invalid` with a `reason`; a valid pending state is kept for a correct callback |
| Pending state older than `ttlMs` (default 15 min) | `expired`; the state is discarded |
| Nothing pending, no params | `none` |

In a regular browser tab only explicit callbacks restore state. A plain reload does not "resume" a wallet flow. Use `standaloneOnly: true` to ignore callbacks outside the installed app entirely.

## Safety properties

- **One-shot:** state is removed as soon as it is restored (or rejected). Return params are stripped from the address bar with `history.replaceState`, and the hook remembers handled URLs, so reloads and re-renders can't replay a restore.
- **Strict parsing:** `signed_xdr`/`xdr` must be base64 (≤100 KB), `hash` a 64-character hex string, `public_key` a `G…` address, and `status` one of the known values. `error` text is stripped of control characters and truncated to 500 characters. Parsing never throws.
- **No open redirects:** `returnPath` must be a same-origin path (`/…`). Absolute and protocol-relative URLs are dropped.
- **Corruption-tolerant:** unreadable or wrong-version storage entries are deleted instead of crashing on every launch.

::: warning Only persist what you could show on screen
The pending state lives in `localStorage`. Store unsigned XDR, form values and route info. Never store secret keys, seed phrases or wallet session secrets. Treat a `signedXdr` from the URL as untrusted input: decode it and verify it is the transaction you built (source, operations, sequence) before submitting.
:::

## Platform notes

- **Android (Chrome, TWA):** wallets that open an `https://` callback inside your PWA's scope relaunch the installed app (enable this with the manifest's `handle_links: "preferred"` or a TWA). `restored` is the common case.
- **iOS / iPadOS:** a standalone PWA cannot be opened by URL. The callback opens in Safari, and **Safari's storage is not shared with the installed PWA**. Expect `resumed` when the user switches back, and confirm the outcome with `useTransactionStatus` or by polling Horizon/RPC for the hash.
- **Desktop:** returns usually happen in the same tab, and the hook works the same way.

## Low-level API

The hook is a thin wrapper over pure functions you can use in a router loader or service worker:

```ts
import {
  isStandaloneDisplayMode,
  savePendingDeepLinkState,
  consumeDeepLinkReturn,
  parseDeepLinkReturn,
  stripDeepLinkReturnParams,
  clearPendingDeepLinkState,
} from "stellar-hooks";

const { returnUrl } = savePendingDeepLinkState({ state, returnPath: "/send" });
// …later, on launch:
const result = consumeDeepLinkReturn(); // { status: "restored" | "resumed" | "expired" | "invalid" | "none", … }
```

All functions accept an injectable `storage`, `now` and URL, for deterministic tests.
