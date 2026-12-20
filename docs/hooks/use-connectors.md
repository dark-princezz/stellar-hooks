# useConnectors

List the wallet connectors available to your app and whether each one is
installed and ready. Use it to build a custom wallet picker.

## Import

```tsx
import { useConnectors } from 'stellar-hooks'
```

## Usage

### Custom wallet picker

```tsx
import { useConnectors, useWallet } from 'stellar-hooks'

function WalletPicker() {
  const { connectors, isDetecting, refresh } = useConnectors()
  const { connect } = useWallet()

  if (isDetecting) return <p>Detecting wallets…</p>

  return (
    <div>
      {connectors.map((connector) => (
        <button
          key={connector.id}
          disabled={!connector.isReady}
          onClick={() => connect(connector.id)}
        >
          <img src={connector.meta.iconUrl} alt="" width={20} />
          {connector.name}
          {!connector.isInstalled && ' (install)'}
        </button>
      ))}
      <button onClick={refresh}>Refresh</button>
    </div>
  )
}
```

### Only installed wallets

```tsx
const { installedConnectors } = useConnectors()

return installedConnectors.map((connector) => (
  <button key={connector.id} onClick={connector.connect}>
    {connector.name}
  </button>
))
```

### Add custom adapters

```tsx
const { connectors } = useConnectors({
  adapters: [myWalletAdapter],
})
```

Adapters registered on `<StellarProvider walletAdapters={...}>` and with
`registerWalletAdapter()` are included automatically.

## Return value

| Field | Type | Description |
|-------|------|-------------|
| `connectors` | `StellarConnector[]` | Every known connector, installed or not |
| `installedConnectors` | `StellarConnector[]` | Connectors whose wallet is installed |
| `isDetecting` | `boolean` | `true` until the first installation check completes |
| `refresh` | `() => void` | Re-run detection, for example after installing an extension |

Each `StellarConnector` has:

| Field | Type | Description |
|-------|------|-------------|
| `id` | `WalletId` | Stable identifier such as `"freighter"` |
| `name` | `string` | Human-readable wallet name |
| `meta` | `WalletMeta` | Icon, install URL, and capability flags |
| `adapter` | `WalletAdapter` | Adapter that performs the connection |
| `isInstalled` | `boolean` | Wallet extension or app is present |
| `isReady` | `boolean` | Installed and usable in a browser |
| `connect` | `() => Promise<string \| null>` | Connects with this connector |

## Related

- [useWallet](/hooks/use-wallet) - Unified connect / sign / disconnect API
- [Wallet Integration](/guide/wallets) - Wallet integration guide
