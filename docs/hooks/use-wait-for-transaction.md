# useWaitForTransaction

Wait for a submitted transaction to reach a final status and return the result
or a typed failure.

## Summary

`useWaitForTransaction` is the read-side companion to `useTransaction` and the
contract hooks. Pass the hash returned at submission time and the hook polls
until the network confirms or rejects it. On-chain failures and timeouts are
returned as `failure` instead of being thrown, so a UI can render the outcome
without a `try`/`catch`.

## Signature

```ts
useWaitForTransaction(
  hash: string | StellarTxHash | null | undefined,
  options?: {
    mode?: "soroban" | "classic";
    pollIntervalMs?: number;
    timeoutSeconds?: number;
    enabled?: boolean;
    onSuccess?: (result: WaitForTransactionResult) => void;
    onFailure?: (failure: TransactionFailure) => void;
  },
): {
  status: "idle" | "pending" | "success" | "failed";
  data: WaitForTransactionResult | null;
  failure: TransactionFailure | null;
  error: Error | null;
  isLoading: boolean;
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  hash: StellarTxHash | null;
  refetch: () => Promise<void>;
  reset: () => void;
};
```

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `mode` | `"soroban" \| "classic"` | `"soroban"` | Poll Soroban RPC or Horizon. |
| `pollIntervalMs` | `number` | `2000` | Delay between polls. |
| `timeoutSeconds` | `number` | `60` | Time before returning a `TRANSACTION_TIMEOUT` failure. |
| `enabled` | `boolean` | `true` | Disable polling until a hash is available. |
| `onSuccess` | `(result) => void` | – | Called once on confirmation. |
| `onFailure` | `(failure) => void` | – | Called once on an on-chain failure or timeout. |

## Return value

| Field | Type | Description |
| --- | --- | --- |
| `status` | `"idle" \| "pending" \| "success" \| "failed"` | Lifecycle state. |
| `data` | `WaitForTransactionResult \| null` | `{ hash, ledger, resultXdr }` once confirmed. |
| `failure` | `TransactionFailure \| null` | Typed failure with `code`, `message`, `hash`, `ledger`, `resultXdr`. |
| `error` | `Error \| null` | Most recent polling error; polling continues after these. |
| `isLoading` | `boolean` | `true` while a poll request is in flight. |
| `isPending` | `boolean` | `true` while waiting for a final status. |
| `isSuccess` | `boolean` | `true` when confirmed. |
| `isError` | `boolean` | `true` when failed or timed out. |
| `hash` | `StellarTxHash \| null` | Hash being watched. |
| `refetch` | `() => Promise<void>` | Poll immediately and restart the timeout window. |
| `reset` | `() => void` | Return to the idle state. |

## Example

```tsx
import { useWaitForTransaction } from "stellar-hooks";

export function Confirmation({ hash }: { hash: string }) {
  const { status, data, failure } = useWaitForTransaction(hash, {
    mode: "soroban",
    timeoutSeconds: 90,
  });

  if (status === "success") {
    return <p>Confirmed in ledger {data?.ledger}.</p>;
  }
  if (status === "failed") {
    return <p role="alert">{failure?.message}</p>;
  }
  return <p>{status === "idle" ? "Waiting to start…" : "Waiting for confirmation…"}</p>;
}
```

## Notes

- `failure.code` is `TRANSACTION_FAILED` for an on-chain failure and
  `TRANSACTION_TIMEOUT` when `timeoutSeconds` expires.
- Network or RPC errors are surfaced through `error` but do not end the wait;
  polling continues until the transaction is final or the timeout expires.
- `refetch` restarts the timeout window, which is useful after a transient RPC
  outage.
