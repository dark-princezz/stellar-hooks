/**
 * @file PriceChart.tsx
 * @description Optional SVG line / candlestick chart for `usePriceHistory` candles.
 * @package stellar-hooks
 * @license MIT
 */

import * as React from "react";
import type { PriceCandle } from "../hooks/usePriceHistory";

export type PriceChartRange = "1h" | "24h" | "7d" | "30d" | "all" | number;

const RANGE_MS: Record<Exclude<PriceChartRange, "all" | number>, number> = {
  "1h": 3_600_000,
  "24h": 86_400_000,
  "7d": 604_800_000,
  "30d": 2_592_000_000,
};

export interface PriceChartProps {
  /** Candles from `usePriceHistory` (any order). */
  candles: PriceCandle[];
  /** `"line"` plots closes; `"candle"` draws OHLC candlesticks. @default "line" */
  type?: "line" | "candle";
  /** Window ending at the newest candle: a preset, `"all"`, or a number of milliseconds. @default "all" */
  range?: PriceChartRange;
  width?: number;
  height?: number;
  /** Accessible label. @default "Price history" */
  title?: string;
  className?: string;
}

const PAD = 8;

/** Candles inside `range`, oldest first. */
export function selectCandlesInRange(candles: PriceCandle[], range: PriceChartRange): PriceCandle[] {
  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  if (range === "all" || sorted.length === 0) return sorted;
  const span = typeof range === "number" ? range : RANGE_MS[range];
  const cutoff = sorted[sorted.length - 1]!.timestamp - span;
  return sorted.filter((c) => c.timestamp >= cutoff);
}

/**
 * Renders price history as a dependency-free SVG line (closes) or candlestick chart.
 *
 * @example
 * ```tsx
 * const { candles } = usePriceHistory({ baseAsset, counterAsset });
 * <PriceChart candles={candles} type="candle" range="7d" />
 * ```
 */
export function PriceChart({
  candles,
  type = "line",
  range = "all",
  width = 480,
  height = 240,
  title = "Price history",
  className,
}: PriceChartProps): React.JSX.Element {
  const data = React.useMemo(() => selectCandlesInRange(candles, range), [candles, range]);

  if (data.length === 0) {
    return (
      <div className={className} role="img" aria-label={title}>
        No price data
      </div>
    );
  }

  const lows = data.map((c) => (type === "candle" ? c.low : c.close));
  const highs = data.map((c) => (type === "candle" ? c.high : c.close));
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const spread = max - min || 1;
  const innerW = width - PAD * 2;
  const innerH = height - PAD * 2;
  const step = innerW / Math.max(data.length, 1);
  const x = (i: number) => PAD + step * i + step / 2;
  const y = (v: number) => PAD + innerH - ((v - min) / spread) * innerH;

  const first = data[0];
  const last = data[data.length - 1];

  return (
    <svg
      className={className}
      role="img"
      aria-label={`${title}: ${first?.close} to ${last?.close}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <title>{title}</title>
      {type === "line" ? (
        <polyline
          fill="none"
          stroke="var(--sh-chart-line, #4f46e5)"
          strokeWidth={2}
          points={data.map((c, i) => `${x(i)},${y(c.close)}`).join(" ")}
        />
      ) : (
        data.map((c, i) => {
          const up = c.close >= c.open;
          const color = up ? "var(--sh-chart-up, #16a34a)" : "var(--sh-chart-down, #dc2626)";
          const bodyTop = y(Math.max(c.open, c.close));
          const bodyH = Math.max(Math.abs(y(c.open) - y(c.close)), 1);
          return (
            <g key={c.timestamp} data-testid="candle">
              <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} stroke={color} />
              <rect
                x={x(i) - Math.max(step * 0.3, 1)}
                y={bodyTop}
                width={Math.max(step * 0.6, 2)}
                height={bodyH}
                fill={color}
              />
            </g>
          );
        })
      )}
    </svg>
  );
}
