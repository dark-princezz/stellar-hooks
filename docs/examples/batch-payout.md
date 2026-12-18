# Batch Payout

Send payouts to many recipients from one connected wallet, with per-recipient
status tracking.

Full runnable app: [`examples/batch-payout`](https://github.com/dark-princezz/stellar-hooks/tree/main/examples/batch-payout).

```tsx
import { Asset, Operation } from '@stellar/stellar-sdk'
import {
  StellarProvider,
  useFreighter,
  useMultiOperationTransaction,
  parsePayoutBatch,
  chunkPayoutRecipients,
  totalPayoutAmount,
} from 'stellar-hooks'

function BatchPayout() {
  const { isConnected, publicKey, connect } = useFreighter()
  const tx = useMultiOperationTransaction({ memo: 'batch payout' })

  const sendBatch = async (input: string) => {
    const { recipients, issues } = parsePayoutBatch(input)
    if (issues.length > 0) {
      console.warn('Validation issues:', issues)
      return
    }

    // Each chunk becomes one multi-operation transaction (max 100 operations).
    for (const chunk of chunkPayoutRecipients(recipients, 100)) {
      await tx.submit(
        chunk.map((recipient) =>
          Operation.payment({
            destination: recipient.address,
            asset: Asset.native(),
            amount: recipient.amount,
          }),
        ),
      )
    }
  }

  if (!isConnected) return <button onClick={connect}>Connect Wallet</button>

  return (
    <div>
      <p>Connected: {publicKey}</p>
      <button onClick={() => sendBatch('G...,10.5,june payout\nG...,3')}>
        Send Batch Payout
      </button>
    </div>
  )
}

function App() {
  return (
    <StellarProvider network="testnet">
      <BatchPayout />
    </StellarProvider>
  )
}

export default App
```

## Input format

Rows of `address,amount[,memo]`, as CSV or newline-separated input (also
accepted as an uploaded `.csv` file):

```csv
address,amount,memo
GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN,10.5,june payout
GB...,3
```

Invalid rows are reported with their line numbers while valid rows still parse,
amounts must be positive decimals with at most 7 decimal places, and memos are
capped at the 28-byte text-memo limit.

## Related

- [useMultiOperationTransaction](/hooks/use-multi-operation-transaction) - transaction hook reference
- [Payment Flow](/examples/payment-flow) - single-payment example
