# useNetworkConfig

Read the full network configuration object.

## Import

```tsx
import { useNetworkConfig } from 'stellar-hooks'
```

## Usage

```tsx
const config = useNetworkConfig()

console.log('Network:', config.network)
console.log('Horizon URL:', config.horizonUrl)
```

Pass an optional preset network to read its configuration without changing the
network configured on `StellarProvider`:

```tsx
const mainnetConfig = useNetworkConfig('mainnet')
```

The same `{ network: 'mainnet' }` override is available on account and offer
read hooks, `useNetworkStatus`, and the `useHorizonServer` / `useSorobanServer`
server hooks. Omitting it continues to use the provider's active network.
`'custom'` can only select the custom configuration already active on the
provider; it cannot select a second custom endpoint.

## Related

- [useNetwork](/hooks/use-network) - Network configuration