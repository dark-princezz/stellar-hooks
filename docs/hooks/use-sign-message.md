# useSignMessage

Sign an arbitrary message with the connected wallet.

## Summary

`useSignMessage` is a focused wrapper around [`useWallet`](./use-wallet) for the
message-signing flow used by login challenges and off-chain attestations. It
checks the active wallet's `supportsSignMessage` capability, forwards an
optional `accountToSign`, and returns the signature while exposing signing state
and a typed error.

## Signature

```ts
useSignMessage(options?: {
  walletId?: WalletId;
  autoConnect?: boolean;
}): {
  signMessage: (message: string, opts?: { accountToSign?: string }) => Promise<string>;
  signature: string | null;
  isSigning: boolean;
  isSupported: boolean;
  error: Error | null;
  publicKey: StellarPublicKey | null;
  isConnected: boolean;
  activeWallet: WalletId | null;
  availableWallets: WalletId[];
  connect: (walletId?: WalletId) => Promise<StellarPublicKey | null>;
  setActiveWallet: (id: WalletId) => void;
  reset: () => void;
};
```

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `walletId` | `WalletId` | auto-detect | Wallet to use when connecting. |
| `autoConnect` | `boolean` | `false` | Restore the last-used wallet on mount. |

## Return value

| Field | Type | Description |
| --- | --- | --- |
| `signMessage` | `(message, opts?) => Promise<string>` | Ask the active wallet to sign. Resolves with the signature. |
| `signature` | `string \| null` | Most recent signature. |
| `isSigning` | `boolean` | `true` while a signature request is in flight. |
| `isSupported` | `boolean` | Whether the active wallet supports message signing. |
| `error` | `Error \| null` | Most recent signing error. |
| `publicKey` | `StellarPublicKey \| null` | Active wallet address. |
| `isConnected` | `boolean` | Whether a wallet is connected. |
| `activeWallet` | `WalletId \| null` | Currently active wallet. |
| `availableWallets` | `WalletId[]` | Installed wallets. |
| `connect` | `(walletId?) => Promise<StellarPublicKey \| null>` | Connect a wallet. |
| `setActiveWallet` | `(id) => void` | Switch wallets without re-prompting. |
| `reset` | `() => void` | Clear `signature` and `error`. |

## Example

```tsx
import { useSignMessage } from "stellar-hooks";

export function SignInButton() {
  const { connect, isConnected, isSupported, isSigning, signMessage, error } =
    useSignMessage({ walletId: "freighter" });

  if (!isConnected) return <button onClick={() => void connect()}>Connect</button>;
  if (!isSupported) return <p>This wallet cannot sign messages.</p>;

  return (
    <>
      <button
        disabled={isSigning}
        onClick={() => void signMessage(`Sign in to example.com at ${Date.now()}`)}
      >
        {isSigning ? "Waiting for wallet…" : "Sign in"}
      </button>
      {error && <p role="alert">{error.message}</p>}
    </>
  );
}
```

## Notes

- Wallets advertise support through `meta.supportsSignMessage`; check
  `isSupported` before showing a sign button.
- Calling `signMessage` without a connected wallet throws a
  `WalletNotConnectedError` (`WALLET_NOT_CONNECTED`).
- An empty message throws a `StellarHookError` with `VALIDATION_ERROR`.
- User rejections preserve `USER_REJECTED`; other wallet failures use
  `WALLET_SIGN_FAILED`.
