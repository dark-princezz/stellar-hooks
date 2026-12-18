# Team token vesting dashboard

Connect Freighter, add one or more vesting contract IDs, and see each schedule as a
`<VestingTimeline />` with a button to claim what has vested.

```bash
npm install
npm run dev
```

## Assumed contract interface

```
get_schedule(beneficiary: Address) -> { total: i128, claimed: i128, start: u64, cliff: u64, end: u64 }
claim(beneficiary: Address)
```

Times are unix seconds, amounts are base units. If your contract differs, adjust the method names and
the `Schedule` type in `src/App.tsx`. Testnet only; the contract IDs are entered by hand, since there
is no on-chain index of a user's schedules.
