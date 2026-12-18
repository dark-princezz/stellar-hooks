# VestingTimeline

Visualizes the claimed, vested and locked portions of a vesting schedule with cliff and "now" markers.

## Summary

A bar split into claimed / vested (unclaimed) / locked, plus a legend. Amounts are `bigint`.

## Example

```tsx
import { VestingTimeline } from "stellar-hooks";

const DAY = 86_400;
const t0 = Math.floor(Date.now() / 1000) - 120 * DAY;

export function Schedule() {
  return (
    <VestingTimeline
      total={1_000_0000000n}
      claimed={100_0000000n}
      start={t0}
      cliff={t0 + 90 * DAY}
      end={t0 + 365 * DAY}
      formatAmount={(a) => `${Number(a) / 1e7} TOKEN`}
    />
  );
}
```

## Notes

- Nothing is vested before the cliff; after it vesting is linear from `start` to `end`.
- Pass `now` to render a fixed point in time (useful for tests and stories).
- Colors: `--sh-vesting-claimed`, `--sh-vesting-vested`, `--sh-vesting-locked`.
