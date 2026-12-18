# Crowdfunding with claimable balances

A reference campaign page built with `stellar-hooks`. Each pledge locks the backer's funds in a **Stellar claimable balance** with time-bound predicates:

- the **campaign owner** can claim a pledge after the deadline, during a fixed claim window;
- the **backer** can reclaim (refund) their pledge once that window ends.

No custom smart contract is needed. Everything runs on classic Stellar operations (`createClaimableBalance` / `claimClaimableBalance`).

## Hooks used

| Hook | Purpose |
|---|---|
| `useFreighter` | Connect the wallet and sign transactions |
| `useClaimableBalances(owner)` | Load every balance the owner can claim, then filter it down to this campaign's pledges |
| `useCreateClaimableBalance` | Create a pledge |
| `useClaimBalance` | Owner claim and backer refund (both are `claimClaimableBalance`) |
| `useTrustline` | Detect or add the trustline needed to claim a non-native asset |

## Timeline and predicates

```
── funding ──────────▶ deadline ── owner claim window ──▶ refundOpensAt ── refunds ──▶
   backers pledge         owner may claim each pledge       backer may reclaim
```

Each pledge is one claimable balance with two claimants:

| Claimant | Predicate | Can claim |
|---|---|---|
| Owner | `and(not(before(deadline)), before(refundOpensAt))` | from `deadline` until just before `refundOpensAt` |
| Backer | `not(before(refundOpensAt))` | from `refundOpensAt` onward |

`refundOpensAt = deadline + claimWindowSeconds`. The two windows **never overlap**, so the owner and a backer can never race to claim the same pledge.

The predicates live in `src/campaign.ts` (`ownerPredicate`, `backerPredicate`, `buildPledgeClaimants`). Pledges are read back with `extractPledges`, which only counts balances with this campaign's asset **and** exact predicate times. Unrelated balances the owner can claim are ignored.

### Important: the goal is not enforced on-chain

Claimable-balance predicates only know about **time**, not about totals. This app shows the owner a **Claim** button only when the goal is met. Nothing on-chain, though, stops a dishonest owner from claiming during their window when the goal was missed. Backers are trusting the owner on that point.

If you need trustless "all-or-nothing" funding, use a Soroban escrow contract (see `examples/freelance-escrow`). Use this pattern when the owner is a known, accountable party.

## UI states

| Phase | Pledge status | Who can act |
|---|---|---|
| Funding open | *Locked until deadline* | Backers can pledge (the owner can't pledge to their own campaign) |
| Owner window, goal met | *Claimable by owner* | The owner sees **Claim** on each pledge |
| Owner window, goal missed | *Goal missed — refund opens soon* | Nobody (refunds open at `refundOpensAt`) |
| Refund window | *Refundable to backer* | Each backer sees **Refund** on their own pledges |

Claimed balances disappear from Horizon. The page remembers how much the owner has claimed (`localStorage`, per campaign), so the pledged total and the "goal met" decision stay stable while pledges are claimed one at a time.

Transaction progress and results go to an `aria-live` region. Validation and transaction errors use `role="alert"`. The progress bar exposes `aria-valuenow` and `aria-valuetext`.

## Trustlines for non-native assets

Use `asset: { type: "credit", code, issuer }` to fund in USDC or any other issued asset:

- The **claiming account must hold a trustline** to the asset, or `claimClaimableBalance` fails with `op_no_trust`. When the connected account has no trustline, the page shows an **Add trustline** button (via `useTrustline`) and disables Claim/Refund until it exists.
- Backers need the trustline (and a balance) to pledge in the first place.
- If the issuer uses `AUTH_REQUIRED`, the claimant also has to be authorized before claiming.
- Native XLM (the default) needs no trustline.

## Running it

```bash
cd examples/crowdfunding-claimable-balances
npm install
VITE_CAMPAIGN_OWNER=G...your_testnet_owner npm run dev
```

1. Fund two testnet accounts with Friendbot: one owner, one backer.
2. Set `VITE_CAMPAIGN_OWNER` to the owner account, then open the app with Freighter on **testnet** using the backer account. Pledge.
3. To test claims and refunds without waiting a week, shorten `deadline` and `claimWindowSeconds` in `src/App.tsx` (for example 2 and 2 minutes).

Predicates are evaluated against **ledger close time**, not your device clock. Right after a boundary, a claim may still fail with `op_cannot_claim` until a new ledger closes (about 5 seconds).

## Tests

- `src/campaign.test.tsx`: predicate XDR, phase boundaries, pledge extraction and filtering, amount math (BigInt stroops, no floating point).
- `src/CrowdfundingPage.test.tsx`: component behaviour against a mocked `stellar-hooks`: pledge creation, validation, owner claim, missed goal, backer refund, trustline gating and error announcements.

Both run with the repository's root Vitest configuration (`examples/**/*.test.tsx`).
