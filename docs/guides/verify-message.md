# Verifying signed messages

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

`verifyMessage` checks a wallet signature against a Stellar public key and a
message. Use it to prove account ownership without submitting a transaction,
for example for sign-in, allowlists, or off-chain orders.

## Import

```ts
import { verifyMessage } from 'stellar-hooks'
```

## Usage

```tsx
import { useWallet, verifyMessage } from 'stellar-hooks'

function SignIn() {
  const { publicKey, signMessage } = useWallet()

  async function handleSignIn() {
    const message = `Sign in to example.com at ${new Date().toISOString()}`
    const signature = await signMessage(message)

    const isValid = verifyMessage(publicKey!, message, signature)
    if (!isValid) throw new Error('Signature does not match this account')
  }

  return <button onClick={handleSignIn}>Sign in</button>
}
```

Always verify on the server before trusting the result. Send the public key,
message, and signature to your backend and run the same `verifyMessage` call
there.

## SEP-53 and raw signatures

By default `verifyMessage` expects a [SEP-53](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md)
signature: wallets sign the SHA-256 hash of `"Stellar Signed Message:\n" +
message`. Freighter and other SEP-53 wallets use this scheme.

Some wallets and hardware signers sign the raw message bytes instead:

```ts
verifyMessage(publicKey, message, signature, { scheme: 'raw' })
```

Signatures are base64 by default. Pass `signatureFormat: 'hex'` for hex-encoded
signatures.

```ts
verifyMessage(publicKey, message, signature, {
  scheme: 'raw',
  signatureFormat: 'hex',
})
```

## Failure handling

`verifyMessage` returns `false` for a mismatched signature, an invalid public
key, a malformed signature, or an unsupported encoding. It never throws, so it
is safe to call with untrusted input.

## Lower-level helpers

- `messageSigningPayload(message, scheme)` returns the bytes a wallet signs.
- `SEP53_MESSAGE_PREFIX` is the SEP-53 domain-separation prefix.

## Related

- [useWallet](/hooks/use-wallet) - Sign messages with the connected wallet
- [Wallet Integration](/guide/wallets) - Wallet integration guide
