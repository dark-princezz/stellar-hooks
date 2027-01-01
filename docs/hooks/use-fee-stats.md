# useFeeStats

Fetch current network fee statistics.

## Import

```tsx
import { useFeeStats } from 'stellar-hooks'
```

## Usage

```tsx
const { feeStats, recommendedFee, isLoading } = useFeeStats({
  percentile: 95, // 50 | 75 | 95 | 99 (default 75)
  refetchInterval: 5000, // 0 disables polling
  enabled: true,
})
```

## Related

- [useTransaction](/hooks/use-transaction) - Transaction building