# Token Launch Page with Trustline Onboarding

A launch page that takes a user from connecting a wallet to holding a newly issued
Stellar token, built with `stellar-hooks`.

## The flow

1. **Connect** Freighter. A wallet on the wrong network is blocked with a warning.
2. **Add a trustline.** The page checks for an existing one and skips this step if
   it finds it.
3. **Buy the token** with XLM. The page shows the most the user can pay, including
   1% slippage, before they approve.

Each step shows whether it is not started, in progress or done, and errors appear
in the step they belong to.

## Run it

You need a testnet token with a sell offer. In
[Stellar Lab](https://lab.stellar.org) on testnet:

1. Create and fund two accounts: an issuer and a distributor.
2. From the distributor, add a trustline to your token (Change Trust).
3. From the issuer, pay the distributor some of the token.
4. From the distributor, sell the token for XLM (Manage Sell Offer).

Then configure and start the app:

```bash
npm install
cp .env.example .env.local   # set the code, issuer and price of your token
npm run dev
```

Open [http://localhost:5181](http://localhost:5181).

## How it works

| Hook | Used for |
|---|---|
| `useFreighter` | Connecting and detecting a network mismatch |
| `useStellarAccount` | Finding the trustline and showing the balance |
| `useTrustline` | Submitting the `changeTrust` operation |
| `usePathPayment` | Buying the token with XLM |

- **Mount signing hooks after connecting.** Every hook that signs reads the wallet
  when it mounts, so steps 2 and 3 are only mounted once a wallet is connected.
- **Strict-receive path payments either fill completely or fail.** A DEX offer could
  stay open unfilled, which is harder to explain to a new user.

## Before using this on mainnet

- Publish a `stellar.toml` so users can verify the issuer.
- If the issuer sets `AUTH_REQUIRED`, it must authorize each trustline before the
  user can buy. This example does not cover that step.

## Tests

From the repository root:

```bash
npx vitest run examples/token-launch
```
