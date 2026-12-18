/**
 * @file VestingTimeline.tsx
 * @description Optional component visualizing the claimed, vested and locked portions of a vesting
 *   schedule between its start, cliff and end.
 * @package stellar-hooks
 * @license MIT
 */

import * as React from "react";

export interface VestingTimelineProps {
  /** Total amount being vested (base units). */
  total: bigint;
  /** Amount already claimed. @default 0n */
  claimed?: bigint;
  /** Start, cliff and end as unix seconds. */
  start: number;
  cliff: number;
  end: number;
  /** Unix seconds to evaluate at. @default now */
  now?: number;
  /** Formats amounts for the legend. @default `String` */
  formatAmount?: (amount: bigint) => string;
  className?: string;
}

/** Fraction (0..1) of the way from `start` to `end` that `t` falls. */
function fraction(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return Math.min(1, Math.max(0, (t - start) / (end - start)));
}

/**
 * A horizontal bar showing the schedule: the cliff marker, the portion claimed, vested-but-unclaimed,
 * and still locked, with a "now" marker.
 *
 * @example
 * ```tsx
 * <VestingTimeline total={1000n} claimed={200n} start={t0} cliff={t0 + 90 * DAY} end={t0 + 365 * DAY} />
 * ```
 */
export function VestingTimeline({
  total,
  claimed = 0n,
  start,
  cliff,
  end,
  now,
  formatAmount = String,
  className,
}: VestingTimelineProps): React.JSX.Element {
  const at = now ?? Math.floor(Date.now() / 1000);
  let vested = 0n;
  if (at >= end || end <= start) vested = total;
  else if (at >= cliff && at > start) vested = (total * BigInt(at - start)) / BigInt(end - start);

  const claimedClamped = claimed > vested ? vested : claimed;
  const claimable = vested - claimedClamped;
  const locked = total - vested;

  const pct = (part: bigint) => (total === 0n ? 0 : Number((part * 10_000n) / total) / 100);
  const cliffPct = fraction(cliff, start, end) * 100;
  const nowPct = fraction(at, start, end) * 100;

  const segments = [
    { key: "claimed", label: "Claimed", amount: claimedClamped, color: "var(--sh-vesting-claimed, #6366f1)" },
    { key: "vested", label: "Vested (unclaimed)", amount: claimable, color: "var(--sh-vesting-vested, #22c55e)" },
    { key: "locked", label: "Locked", amount: locked, color: "var(--sh-vesting-locked, #cbd5e1)" },
  ];

  return (
    <figure className={className} aria-label="Vesting timeline" style={{ margin: 0 }}>
      <div style={{ position: "relative", height: 16, display: "flex", borderRadius: 8, overflow: "hidden" }}>
        {segments.map((s) => (
          <div key={s.key} data-segment={s.key} style={{ width: `${pct(s.amount)}%`, background: s.color }} />
        ))}
      </div>
      <div style={{ position: "relative", height: 20 }} aria-hidden="true">
        <span style={{ position: "absolute", left: `${cliffPct}%`, transform: "translateX(-50%)", fontSize: 12 }}>
          ▲ cliff
        </span>
        <span style={{ position: "absolute", left: `${nowPct}%`, transform: "translateX(-50%)", fontSize: 12, top: 12 }}>
          ● now
        </span>
      </div>
      <figcaption>
        <ul style={{ listStyle: "none", padding: 0, margin: "16px 0 0" }}>
          {segments.map((s) => (
            <li key={s.key}>
              <span style={{ display: "inline-block", width: 10, height: 10, background: s.color, marginRight: 6 }} />
              {s.label}: {formatAmount(s.amount)}
            </li>
          ))}
          <li>
            Cliff: {new Date(cliff * 1000).toISOString().slice(0, 10)} · End:{" "}
            {new Date(end * 1000).toISOString().slice(0, 10)}
          </li>
        </ul>
      </figcaption>
    </figure>
  );
}
