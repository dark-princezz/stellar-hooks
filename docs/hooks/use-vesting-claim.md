# useVestingClaim

Claim the currently vested amount from a vesting contract and refresh the schedule.

## Summary

Calls `claim(beneficiary)`, signs with the connected wallet, then re-reads the schedule so `schedule` reflects the new claimed amount.

## Signature

```ts
useVestingClaim(
  contractId: string,
  beneficiary: string | null | undefined,
  options?: UseVestingScheduleOptions & { claimMethod?: string },
): {
  claim: () => Promise<void>;
  schedule: VestingSchedule | null;
  claimable: bigint;
  status: TransactionStatus;
  isClaiming: boolean;
  isLoading: boolean;
  error: Error | null;
  reset: () => void;
}
```

## Contract interface

Same as [useVestingSchedule](./use-vesting-schedule), plus `claim(beneficiary: Address)`.

## Example

```tsx
import { useFreighter, useVestingClaim } from "stellar-hooks";

export function ClaimButton({ contractId }: { contractId: string }) {
  const { publicKey } = useFreighter();
  const { claim, claimable, isClaiming, error } = useVestingClaim(contractId, publicKey);

  return (
    <div>
      <button disabled={claimable === 0n || isClaiming} onClick={() => void claim()}>
        {isClaiming ? "Claiming…" : `Claim ${claimable.toString()}`}
      </button>
      {error && <p>{error.message}</p>}
    </div>
  );
}
```

## Notes

- The wallet prompts before anything is submitted.
- `claimable` is `0n` until a schedule has loaded and the cliff has passed.
