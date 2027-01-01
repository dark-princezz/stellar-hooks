# Session Keys (`useSessionKey`)

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

`useSessionKey` creates a short-lived, scoped Ed25519 signing key authorized to act for the connected Stellar account so interactive apps (such as games or trading interfaces) can sign repeated actions without prompting the user's wallet on every click.

## Quick Start

```tsx
import { useSessionKey } from "stellar-hooks";

function GameActions({ gameContractId }: { gameContractId: string }) {
  const {
    session,
    isActive,
    createSession,
    signTransaction,
    revokeSession,
  } = useSessionKey({
    ttlMs: 15 * 60 * 1000, // 15 minutes
    scope: {
      contracts: [
        { contractId: gameContractId, methods: ["move", "attack", "claim"] },
      ],
      maxSpend: "10", // 10 XLM cumulative cap
      maxSpendPerTx: "2", // 2 XLM per-transaction cap
      maxTransactions: 100,
    },
  });

  // 1. One-time wallet approval to authorize the ephemeral key
  async function startSession() {
    await createSession();
  }

  // 2. Subsequent actions sign locally without a wallet popup
  async function performMove(unsignedTxXdr: string) {
    const signedXdr = await signTransaction(unsignedTxXdr);
    return signedXdr;
  }

  // 3. Revoke early when done
  async function endSession() {
    await revokeSession();
  }

  return isActive ? (
    <button onClick={endSession}>End Session ({session?.publicKey})</button>
  ) : (
    <button onClick={startSession}>Start 15-min Session</button>
  );
}
```

## Permission Scopes

Every transaction passed to `signTransaction` is parsed and verified against the session key's `scope` before signing. If any check fails, `signTransaction` refuses to sign and throws a `SessionKeyScopeError` with a structured `violationCode`.

| Option | Purpose |
| --- | --- |
| `contracts` | Allowlist of Soroban contract IDs (`"C..."`) or `{ contractId, methods }` entries. |
| `methods` | Global allowlist of permitted contract method names. |
| `spendLimits` | Per-asset `{ asset, maxPerTx, maxTotal }` caps (supports `"XLM"`, `"CODE:ISSUER"`, and SEP-41 token contract IDs). |
| `maxSpend` / `maxSpendPerTx` | Shorthand cumulative and per-transaction native XLM spend caps (`bigint` stroops or decimal string). |
| `allowClassicPayments` | Whether classic payment operations are permitted (defaults to `false` when `contracts` is set). |
| `maxTransactions` | Maximum total transactions the session key may sign. |

Account-management operations (such as `setOptions`, `accountMerge`, or `changeTrust`) are always rejected by scoped session keys so a leaked session key has strictly bounded impact.

You can also perform dry-run checks before building or submitting transactions using `canSignTransaction(txXdr)` and `canInvoke({ contractId, method, amount, asset })`.

## Storage & Protection at Rest

### Memory-Only by Default

By default (`persistence: { mode: "memory" }`), session key secret seeds live **strictly in a module-scoped in-memory `Map`**:

- They are **never** written to `localStorage`, `sessionStorage`, IndexedDB, or cookies.
- Closing or refreshing the tab immediately destroys the ephemeral key.
- The raw `secretKey` is intentionally omitted from the React `session` state object (`SessionKeyInfo`) to prevent accidental leakage into DevTools, analytics, or logs.
- An automatic expiration timer wipes the key from memory as soon as `expiresAt` is reached.

### Opt-In Persistence and Encryption at Rest

If your application needs a session key to survive page reloads, you can opt in explicitly via `persistence`:

```tsx
const sessionKey = useSessionKey({
  ttlMs: 30 * 60 * 1000,
  scope: {
    contracts: [{ contractId: GAME_CONTRACT_ID, methods: ["move"] }],
  },
  persistence: {
    mode: "sessionStorage", // or "localStorage" | "custom"
    passphrase: userDerivedPassphrase,
  },
});
```

#### How Persisted Keys Are Protected at Rest

1. **Built-in Web Crypto Encryption (`passphrase`)**:
   - When `persistence.passphrase` is provided, the serialized session payload is encrypted before writing using the standard Web Crypto API (`crypto.subtle`):
     - **Key Derivation**: `PBKDF2` with `SHA-256`, **210,000 iterations**, and a fresh cryptographically random **16-byte salt** per write.
     - **Authenticated Encryption**: `AES-GCM` with a **256-bit key** and a fresh random **12-byte IV** per write.
   - The stored value is a versioned JSON envelope (`{ v: 1, encrypted: true, alg: "AES-GCM-256", kdf: "PBKDF2-SHA256", iterations, salt, iv, payload }`). Tampering with the ciphertext causes AES-GCM authentication to fail on load.

2. **Custom Encryption Hooks (`encrypt` / `decrypt`)**:
   - Apps integrating with hardware-backed keystores, WebAuthn PRF outputs, or platform secure enclaves (e.g. React Native Keychain / SecureStore) can supply custom `encrypt` and `decrypt` functions alongside `mode: "custom"` and a `StorageAdapter`.

3. **Storage Scope Recommendations**:
   - Prefer `mode: "memory"` whenever possible.
   - If reload survival is required, prefer `mode: "sessionStorage"` (tab-scoped, cleared on tab close) with `passphrase` or `encrypt`/`decrypt` over `localStorage`.
   - Always pair opt-in persistence with tight permission scopes (`contracts`, `methods`, `spendLimits`) and a short `ttlMs`, and call `revokeSession()` on logout so the signer is removed on-chain as well as locally.
