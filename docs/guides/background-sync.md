# Submitting Queued Transactions with Background Sync

> **Last verified:** stellar-hooks v0.2.0 (2026-12-18)

Mobile users lose connectivity at the worst moments: after signing, before submitting. This guide shows how to **queue an already-signed transaction** locally and submit it once the device is back online. Where the browser supports it, the [Background Sync API](https://developer.mozilla.org/docs/Web/API/Background_Synchronization_API) does the submission. Everywhere else (including iOS Safari), a fallback built on page events does it.

::: warning Only queue signed transactions
Queue the **signed XDR envelope**. Never persist secret keys, seed phrases or wallet session tokens to IndexedDB or a service worker. A signed envelope can only do what it already authorizes, and only until it expires.
:::

## How it fits together

```
 Page (React)                         Service worker                    Network
 ─────────────                        ──────────────                    ───────
 sign tx (wallet) ─┐
                   ├─► IndexedDB "tx-queue" ◄──── read on "sync" ───┐
 submit fails /    │   { hash, xdr, maxTime, … }                    │
 navigator.onLine  ┘                                                │
 = false           ─► registration.sync.register("submit-tx") ──────┤
                                                                    ▼
 "online" / visibilitychange  ─► drain queue (fallback)   POST to Horizon / RPC
```

1. Build and sign the transaction **with explicit time bounds** (`setTimeout(…)`). This is what makes it safe to keep around.
2. If submission fails because the device is offline, write the envelope to IndexedDB.
3. Ask the service worker to run a one-off sync (`registration.sync.register`).
4. When connectivity returns, the browser wakes the service worker. It submits each queued envelope, handles the result, and removes it.
5. As a fallback, the page also drains the queue on `online`, on `visibilitychange` → visible, and on a manual **Retry** button.

## 1. Sign with a deadline you can live with

```ts
import { TransactionBuilder, Networks } from "@stellar/stellar-sdk";

const tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: Networks.TESTNET })
  .addOperation(op)
  // Upper time bound: the network rejects the tx after this (tx_too_late).
  .setTimeout(15 * 60) // 15 minutes; pick what your use case tolerates
  .build();

const signedXdr = await signTransaction(tx.toXDR(), { networkPassphrase: Networks.TESTNET });
```

Store `tx.timeBounds.maxTime` with the envelope. The queue uses it to throw away envelopes that can no longer succeed, instead of retrying them forever.

## 2. Persist the envelope (page side)

A tiny IndexedDB wrapper keeps the example dependency-free. The [`idb`](https://github.com/jakearchibald/idb) library works too.

```ts
// tx-queue.ts — shared by the page and the service worker
export interface QueuedTx {
  hash: string;          // tx hash: idempotency key and primary key
  xdr: string;           // signed envelope (base64)
  network: "horizon" | "rpc";
  endpoint: string;      // e.g. https://horizon-testnet.stellar.org
  maxTime: number;       // unix seconds; 0 = no upper bound (avoid!)
  attempts: number;
  queuedAt: number;
}

const DB = "stellar-tx-queue";
const STORE = "pending";

export function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "hash" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openQueue().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const enqueue = (item: QueuedTx) => tx("readwrite", (s) => s.put(item)); // put = idempotent by hash
export const dequeue = (hash: string) => tx("readwrite", (s) => s.delete(hash));
export const listQueued = () => tx<QueuedTx[]>("readonly", (s) => s.getAll());
```

Queue on a network failure, then register a sync:

```ts
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { enqueue } from "./tx-queue";

export async function submitOrQueue(signedXdr: string, horizonUrl: string, passphrase: string) {
  const parsed = TransactionBuilder.fromXDR(signedXdr, passphrase);
  const item = {
    hash: parsed.hash().toString("hex"),
    xdr: signedXdr,
    network: "horizon" as const,
    endpoint: horizonUrl,
    maxTime: Number(parsed.timeBounds?.maxTime ?? 0),
    attempts: 0,
    queuedAt: Date.now(),
  };

  if (navigator.onLine) {
    try {
      return await submitToHorizon(item); // see step 3
    } catch (err) {
      if (!isNetworkError(err)) throw err; // a real rejection must not be queued
    }
  }

  await enqueue(item);
  const reg = await navigator.serviceWorker?.ready;
  if (reg && "sync" in reg) {
    await (reg as ServiceWorkerRegistration & { sync: { register(tag: string): Promise<void> } })
      .sync.register("submit-tx");
  }
  return { queued: true as const, hash: item.hash };
}

function isNetworkError(err: unknown) {
  // fetch rejects with TypeError on network failure; axios sets no response.
  return err instanceof TypeError || (typeof err === "object" && err !== null && !("response" in err));
}
```

## 3. Submit from the service worker

```ts
// sw.ts
/// <reference lib="webworker" />
import { listQueued, dequeue, enqueue, type QueuedTx } from "./tx-queue";
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("sync", (event: any) => {
  if (event.tag === "submit-tx") event.waitUntil(drainQueue());
});

export async function drainQueue() {
  for (const item of await listQueued()) {
    const now = Math.floor(Date.now() / 1000);
    if (item.maxTime && now > item.maxTime) {
      await dequeue(item.hash);
      await notifyClients({ type: "tx-expired", hash: item.hash });
      continue;
    }
    const outcome = await submitToHorizon(item);
    if (outcome === "retry") {
      await enqueue({ ...item, attempts: item.attempts + 1 });
      throw new Error("retry later"); // rejecting waitUntil asks the browser to retry the sync
    }
    await dequeue(item.hash);
    await notifyClients({ type: `tx-${outcome}`, hash: item.hash });
  }
}

/** Returns "success" | "failed" | "retry". */
export async function submitToHorizon(item: QueuedTx): Promise<"success" | "failed" | "retry"> {
  // 1. Idempotency: did an earlier attempt already land?
  const existing = await fetch(`${item.endpoint}/transactions/${item.hash}`);
  if (existing.ok) return "success";

  // 2. Submit (Horizon expects form-encoded `tx`).
  let res: Response;
  try {
    res = await fetch(`${item.endpoint}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ tx: item.xdr }),
    });
  } catch {
    return "retry"; // still offline
  }
  if (res.ok) return "success";
  if (res.status === 504 || res.status >= 500) return "retry"; // Horizon timeout/outage: the tx may still land

  // 4xx: the network rejected the envelope. tx_bad_seq, tx_too_late and op_* codes
  // are permanent for this envelope, so never retry them; the user must re-sign.
  // (Inspect body.extras.result_codes to tell the user why.)
  return "failed";
}

async function notifyClients(message: unknown) {
  for (const client of await self.clients.matchAll({ includeUncontrolled: true })) client.postMessage(message);
}
```

For Soroban, submit with `rpc.Server#sendTransaction`. Treat a `PENDING` status as accepted, then poll `getTransaction(hash)`. `TRY_AGAIN_LATER` maps to `"retry"`. `ERROR` maps to `"failed"`.

## 4. Fallbacks the page should always install

Background Sync is an **optimization**, not a guarantee. Always drain the queue from the page as well:

```ts
import { useEffect } from "react";
import { drainQueue } from "./sw-shared"; // same logic, imported into the page bundle

export function useDrainTxQueue() {
  useEffect(() => {
    const run = () => { if (navigator.onLine) void drainQueue().catch(() => {}); };
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    run(); // on app start / foreground
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
```

Also show queued items in the UI, with a manual **Retry now** button and a **Discard** button. Users need to know a payment is *pending*, not *sent*.

Run only one drain at a time. Use a [Web Lock](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) (`navigator.locks.request("tx-queue", drainQueue)`) or an in-memory flag, so the service worker and an open tab don't submit the same envelope at the same moment. The hash check in step 3 keeps a double submission harmless, but the lock avoids misleading error messages.

## Risks and limitations

### Sequence numbers (`tx_bad_seq`)

A signed transaction pins the source account's **next sequence number**. If anything else uses that account in the meantime (another tab, another device, a second queued tx submitted out of order), the queued envelope fails with `tx_bad_seq` and **can never succeed**. Re-submitting does not help: the user has to re-sign a new transaction.

- Queue **at most one** envelope per source account, or keep queued envelopes in sequence order and submit them strictly in order.
- On `tx_bad_seq`, discard the envelope and ask the user to rebuild and re-sign. Do not auto-re-sign without fresh confirmation.
- Fee-bump wrappers do not fix this: the inner transaction's sequence number still has to be valid.

### Timeouts (`tx_too_late`)

Envelopes **expire** at their upper time bound (`setTimeout` in the builder). This is a safety feature: an old payment won't surprise the user days later. Choose a window that matches user expectations (minutes to an hour). Discard expired items before submitting. Never build queued transactions with an infinite timeout (`setTimeout(0)`).

For Soroban, resource footprints and `minResourceFee` from simulation also go stale. Re-simulate whenever possible. A queued Soroban envelope that worked when signed may fail with `txSorobanInvalid` or a resource error later.

### Duplicate submissions and idempotency

A transaction's **hash is its identity**: the network applies a given envelope at most once. Duplicates are therefore safe on-chain, but your UI must handle them:

- Use the hash as the IndexedDB key (`put` is an upsert).
- Before submitting, check `GET /transactions/{hash}` (Horizon) or `getTransaction` (RPC). If it already succeeded, mark it done.
- After a timeout (`504` from Horizon, or `PENDING` with no result from RPC), the tx **may have landed**. Poll by hash before deciding it failed.
- A duplicate that lost the race returns `tx_bad_seq`. Check by hash before treating that as a failure.

### Browser support

| Environment | One-off Background Sync | What to rely on |
|---|---|---|
| Chrome / Edge (desktop & Android) | ✅ Supported | Sync and page fallbacks |
| Firefox | ❌ Not supported | Page fallbacks (`online`, visibility, manual retry) |
| Safari macOS | ❌ Not supported | Page fallbacks |
| **iOS / iPadOS Safari and installed PWAs** | ❌ **Not supported** | Page fallbacks only. The service worker is not woken when connectivity returns, and background execution is heavily restricted. |
| Periodic Background Sync | Chromium only, installed PWAs, engagement-gated | Don't depend on it for payments |

Always feature-detect: `"serviceWorker" in navigator && "SyncManager" in window`. Even on supporting browsers, the sync event can be delayed (battery saver, data saver), is retried a limited number of times, and is dropped if the user clears site data. **On iOS the queued transaction is submitted the next time the user opens the app while online**, so tell users that.

### Storage and privacy

- IndexedDB can be evicted under storage pressure, and Safari deletes it after 7 days without interaction for non-installed sites. Call `navigator.storage.persist()` for installed PWAs, and treat the queue as best-effort.
- Signed envelopes are not secret, but they reveal amounts, destinations and memos. Clear them once handled.
- If you submit through your own backend (for example a [proxy that adds provider API keys](./rpc-custom-headers.md)), the service worker should call that backend, not the provider directly.

## Checklist

- [ ] Transactions are signed with a finite `setTimeout` and `maxTime` is stored with the envelope
- [ ] One queued envelope per source account (or strict sequence order)
- [ ] Queue key is the transaction hash, and the hash is checked before each submit
- [ ] `tx_bad_seq` / `tx_too_late` → discard and prompt to re-sign; `5xx` / offline → retry
- [ ] Background Sync is feature-detected, and `online` + foreground + manual retry fallbacks are always installed
- [ ] The UI shows queued transactions as *pending*, with retry and discard actions
- [ ] No secrets in IndexedDB or the service worker
