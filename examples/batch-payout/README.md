# Batch Payout Example (#1334)

Send payouts to many recipients from a single connected Freighter wallet.

## What it demonstrates

- **Batch input**: paste CSV/newline input or upload a `.csv`/`.txt` file with
  rows of `address,amount[,memo]`. Blank lines, `#` comments, and a leading
  `address,amount,memo` header row are ignored.
- **Validation**: every row is validated (Stellar `G...` address, positive
  amount with at most 7 decimals, memo capped at 28 bytes). Invalid rows are
  listed with their line numbers; valid rows still parse.
- **Batch chunking**: recipients are split into chunks of at most 100
  operations (Stellar's per-transaction operation limit) using
  `chunkPayoutRecipients`. The chunk size is adjustable from the UI.
- **Transaction submission**: each chunk is submitted as one multi-operation
  transaction through `useMultiOperationTransaction`, signing with Freighter
  and polling until confirmation.
- **Per-recipient status table**: every row reports
  `pending → submitted → confirmed` (or `failed`) plus the confirming
  transaction hash or the error message.

## Run it

```bash
cd examples/batch-payout
npm install
npm run dev
```

The app targets **testnet**; fund the connected account with the Friendbot if
needed.

## Input format

```csv
address,amount,memo
GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN,10.5,june payout
GB...,3
```

## Note on memos

A Stellar transaction carries a single memo, so per-recipient memos cannot be
attached to individual operations inside a shared chunk transaction. Memos are
parsed, displayed, and validated (28-byte text-memo limit); when a chunk
contains exactly one recipient, pass its memo via the
`useMultiOperationTransaction({ memo })` option if you need it on-chain.
