# Tip Jar Widget

An embeddable tip jar that creates Stellar payment links and lists incoming tips,
built with `stellar-hooks`.

## Features

- Preset or custom XLM amounts, with an optional message sent as the memo
- SEP-7 payment links (`web+stellar:pay?...`) to open in a wallet or share
- A recent tips feed that refreshes every 5 seconds
- A confirmation when a new tip arrives after a link is created

## Run it

```bash
npm install
cp .env.example .env.local   # then set VITE_TIP_RECIPIENT to a funded testnet account
npm run dev
```

Open [http://localhost:5180](http://localhost:5180).

## Embed it

Copy `src/TipJar.tsx`, `src/tips.ts` and the `.tip-jar` styles from
`src/index.css`, then render the widget inside a `StellarProvider`:

```tsx
import { StellarProvider } from "stellar-hooks";
import { TipJar } from "./TipJar";

<StellarProvider network="testnet">
  <TipJar recipient="G..." title="Support the show" presets={["2", "5", "20"]} />
</StellarProvider>;
```

| Prop | Default | Description |
|---|---|---|
| `recipient` | required | Account that receives tips |
| `title` | `"Leave a tip"` | Heading and accessible name |
| `presets` | `["1", "5", "10"]` | Suggested amounts in XLM |
| `pollInterval` | `5000` | Milliseconds between checks for new tips |

## How it works

| Hook or helper | Used for |
|---|---|
| `useStellarContext` | Network passphrase, so wallets use the right network |
| `buildSep7PayUri` | Validating the tip and building the link |
| `useOperations` | Polling the recipient's operations |

## Limitations

- The confirmation means that a tip arrived after the link was created. It does
  not prove who sent it. To match a payment to an order, use a unique memo with
  `useInvoice`.
- The feed shows XLM payments found in the account's last 25 operations. Memos
  belong to transactions rather than operations, so they are not shown.

## Tests

From the repository root:

```bash
npx vitest run examples/tip-jar
```
