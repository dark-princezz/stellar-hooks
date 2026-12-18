import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PriceChart, selectCandlesInRange } from "../PriceChart";
import type { PriceCandle } from "../../hooks/usePriceHistory";

const candle = (timestamp: number, close: number): PriceCandle => ({
  timestamp,
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
  average: close,
  baseVolume: 1,
  counterVolume: 1,
  tradeCount: 1,
});
const H = 3_600_000;
const data = [candle(3 * H, 12), candle(0, 10), candle(1 * H, 11), candle(2 * H, 9)];

describe("<PriceChart />", () => {
  it("filters by range, oldest first", () => {
    expect(selectCandlesInRange(data, "all").map((c) => c.close)).toEqual([10, 11, 9, 12]);
    expect(selectCandlesInRange(data, H * 2).map((c) => c.close)).toEqual([11, 9, 12]);
    expect(selectCandlesInRange(data, "1h").map((c) => c.close)).toEqual([9, 12]);
  });

  it("renders a line", () => {
    const { container } = render(<PriceChart candles={data} />);
    expect(container.querySelector("polyline")).not.toBeNull();
  });

  it("renders one candlestick per candle", () => {
    render(<PriceChart candles={data} type="candle" />);
    expect(screen.getAllByTestId("candle")).toHaveLength(4);
  });

  it("shows a message when empty", () => {
    render(<PriceChart candles={[]} />);
    expect(screen.getByText("No price data")).toBeTruthy();
  });
});
