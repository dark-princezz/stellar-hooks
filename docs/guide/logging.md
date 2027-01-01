# Logging

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

Hooks can report cache hits, RPC calls, transaction state changes, retries and
errors. Send these entries to your own logger, and choose how much each hook logs.

Logging is off by default, apart from a few development warnings.

## Set up logging

Pass `logging` to the provider:

```tsx
import { StellarProvider, type HookLoggingConfig } from 'stellar-hooks'

const logging: HookLoggingConfig = {
  level: 'warn',
  hooks: {
    usePayment: 'debug',
    useStellarAccount: 'silent',
  },
}

<StellarProvider network="testnet" logging={logging}>
  <App />
</StellarProvider>
```

Define the object outside your component, or memoize it. To configure logging
outside React, call `configureHookLogging(logging)`.

The configuration applies to the whole app. If several mounted providers set
`logging`, the most recently applied one wins.

## Levels

| Level | What is logged |
|---|---|
| `debug` | Everything, including RPC calls and state changes |
| `info` | `info`, `warn` and `error` |
| `warn` | `warn` and `error` |
| `error` | `error` only |
| `silent` | Nothing |

The level for a hook is the first of these that applies:

1. Its own entry in `hooks`
2. The entry for the hook it is built on: `useStellarQuery` for queries, or
   `useTransactionCore` for transactions
3. `debug`, when the debug flag is on
4. The global `level`
5. `warn` if you set a custom `logger`, otherwise `silent`

## Use your own logger

Implement `HookLogger`. Each method receives a message and a context object, which
always includes the `hook` name.

```ts
import type { HookLogger } from 'stellar-hooks'

// Pino takes the metadata first
const logger: HookLogger = {
  debug: (message, context) => pino.debug(context, message),
  info: (message, context) => pino.info(context, message),
  warn: (message, context) => pino.warn(context, message),
  error: (message, context) => pino.error(context, message),
}
```

Errors thrown by your logger are ignored, so they cannot break a transaction.

::: warning
At `debug`, entries can include transaction hashes, RPC URLs and cache keys that
contain account addresses. Check your privacy requirements before sending them to a
third party.
:::

## Debug flag

To turn on debug output in a running app, set the flag in the browser console and
reproduce the problem:

```js
localStorage.setItem('stellar-hooks:debug', 'true')
```

Per-hook levels still apply, so a hook set to `silent` stays silent.

## Log from your own hooks

```ts
import { createHookLogger } from 'stellar-hooks'

const log = createHookLogger('useMyHook')
log.debug('Cache hit', { key })
```
