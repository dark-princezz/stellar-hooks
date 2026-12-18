# useVestingSchedule

Read a beneficiary's cliff + linear vesting schedule from a vesting contract.

## Summary

Returns total, vested, claimed, claimable, remaining and locked amounts, plus the cliff and end times.

## Signature

```ts
useVestingSchedule(
  contractId: string | null | undefined,
  beneficiary: string | null | undefined,
  options?: { method?: string; enabled?: boolean; refetchInterval?: number; now?: number },
): { schedule: VestingSchedule | null; isLoading: boolean; error: Error | null; refetch: () => Promise<void> }
```

## Contract interface

The contract must expose `get_schedule(beneficiary: Address)` returning a map/struct with
`total`, `claimed` (i128) and `start`, `cliff`, `end` (u64 unix seconds). Use `options.method` if
yours is named differently. Amounts are base units (stroops), not decimals.

## Example

```tsx
import { useVestingSchedule } from "stellar-hooks";

export function VestingSummary({ contractId, account }: { contractId: string; account: string }) {
  const { schedule, isLoading, error } = useVestingSchedule(contractId, account, {
    refetchInterval: 15_000,
  });

  if (isLoading) return <p>Loading…</p>;
  if (error) return <p>{error.message}</p>;
  if (!schedule) return null;

  return (
    <ul>
      <li>Total: {schedule.total.toString()}</li>
      <li>Vested: {schedule.vested.toString()}</li>
      <li>Claimed: {schedule.claimed.toString()}</li>
      <li>Remaining: {schedule.remaining.toString()}</li>
      <li>Cliff: {new Date(schedule.cliff * 1000).toISOString()}</li>
      <li>End: {new Date(schedule.end * 1000).toISOString()}</li>
    </ul>
  );
}
```

## Notes

- Nothing before the cliff is vested; after it, vesting is linear from `start` to `end`.
- Vested amounts are computed client-side from the stored schedule at the current time.

## Related

- [useVestingClaim](./use-vesting-claim)
