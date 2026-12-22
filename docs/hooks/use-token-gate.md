# useTokenGate

Check whether an account holds at least a required amount of an asset, for access control in the UI.

## Import

```tsx
import { useTokenGate } from 'stellar-hooks'
```

## Usage

```tsx
const { publicKey } = useWallet()
const { status, hasAccess, balance } = useTokenGate(
  publicKey,
  { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' },
  { minAmount: '10' }
)

if (status === 'loading') return <Spinner />
return hasAccess ? <Members /> : <p>Hold 10 USDC to unlock this page (you have {balance ?? '0'}).</p>
```

Pass `"native"` as the asset to gate on XLM.

## Options

`minAmount` is the minimum holding in whole units (default: any non-zero holding). All `useAssetBalance` options
(`refetchInterval`, `stream`, ...) are accepted too.

## Return value

| Field | Description |
| --- | --- |
| `status` | `disconnected`, `loading`, `granted`, `denied` or `error` |
| `hasAccess` | `true` only when `status` is `granted` |
| `balance` | Current balance (`"0"` when the account has no line for the asset), `null` while unknown |
| `required` | The `minAmount` that was checked |
| `isLoading`, `error`, `refetch` | From the underlying balance lookup |

::: warning
This runs in the browser and can be bypassed. Recheck on your server before returning sensitive data.
:::

## Related

- [Gate](/hooks/gate) - Component wrapper that renders children only when the check passes
- [useAssetBalance](/hooks/use-asset-balance) - Balance queries
