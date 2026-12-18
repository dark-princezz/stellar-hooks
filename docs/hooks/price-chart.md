# PriceChart

Dependency-free SVG chart for `usePriceHistory` candles.

## Summary

Renders closes as a line or OHLC candlesticks, limited to a range ending at the newest candle.

## Example

```tsx
import { Asset } from "@stellar/stellar-sdk";
import { PriceChart, usePriceHistory } from "stellar-hooks";

const usdc = new Asset("USDC", "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");

export function XlmUsdc() {
  const { candles } = usePriceHistory({ baseAsset: Asset.native(), counterAsset: usdc, limit: 200 });
  return <PriceChart candles={candles} type="candle" range="7d" />;
}
```

## Props

| Prop | Default | Notes |
| --- | --- | --- |
| `candles` | required | Any order; sorted internally |
| `type` | `"line"` | `"line"` or `"candle"` |
| `range` | `"all"` | `"1h"`, `"24h"`, `"7d"`, `"30d"`, `"all"`, or milliseconds |
| `width` / `height` | 480 / 240 | |
| `title` | `"Price history"` | Accessible label |

Colors follow `--sh-chart-line`, `--sh-chart-up`, `--sh-chart-down`.
