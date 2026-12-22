# Gate

Render children only when an account holds enough of an asset; show a fallback otherwise.

## Import

```tsx
import { Gate } from 'stellar-hooks'
```

## Usage

```tsx
<Gate
  publicKey={publicKey}
  asset={{ code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' }}
  minAmount="10"
  loading={<Spinner />}
  fallback={(gate) => <p>Hold 10 USDC to unlock this section (you have {gate.balance ?? '0'}).</p>}
>
  <MembersArea />
</Gate>
```

## Props

| Prop | Description |
| --- | --- |
| `publicKey` | Account to check, for example `useWallet().publicKey` |
| `asset` | `"native"` or `{ code, issuer }` |
| `minAmount` | Minimum holding in whole units (default: any non-zero holding) |
| `options` | Extra `useAssetBalance` options such as `refetchInterval` |
| `fallback` | Node, or a function receiving the gate state; shown when denied or disconnected |
| `loading` | Shown while loading (default: `fallback`) |
| `error` | Shown when the balance cannot be read (default: `fallback`) |

`Gate` hides UI only. Recheck on the server before returning sensitive data.

## Related

- [useTokenGate](/hooks/use-token-gate) - The hook behind this component
