---
title: Provider nesting and multi-network patterns
description: How to nest Stellar providers and select networks when an app needs more than one configuration.
---

# Provider nesting and multi-network patterns

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

Some apps need more than one Stellar configuration at the same time. Common cases include:

- showing **mainnet** and **testnet** data side by side
- rendering a **staging/custom** environment next to a public network
- isolating one feature subtree to a different network while the rest of the app keeps its default

`stellar-hooks` supports this by scoping hooks through providers. Hooks read configuration from the nearest Stellar provider, so you can nest or place providers side by side to control which network a subtree uses.

## Core building blocks

| Piece | Use it for |
| --- | --- |
| `StellarProvider` / `StellarHooksProvider` | Provide one Stellar config to a React subtree (`network`, `customConfig`, endpoints, etc.). |
| `createNetworkClient(config)` | Build a reusable, validated, immutable client object for one network. |
| `NetworkClientProvider` | Scope a subtree to a specific `NetworkClient`. |
| `useNetworkClient()` | Read the active client from the nearest `NetworkClientProvider` (returns `null` outside one). |
| `NetworkProvider` / `useNetworkSwitcher()` | Local UI state for picking a network value (it does not configure Stellar endpoints by itself). |

## Pattern 1: One app, one network

For the common case, wrap your app once:

```tsx
import { StellarProvider } from "stellar-hooks";

export function App() {
  return (
    <StellarProvider network="testnet">
      <Dashboard />
    </StellarProvider>
  );
}
```

All hooks in `Dashboard` use the nearest provider's configuration.

## Pattern 2: Side-by-side networks (recommended for multi-network UIs)

When you need to display data from multiple networks at once, create one client per network and give each subtree its own `NetworkClientProvider`. This keeps configs isolated and makes the selected network explicit.

```tsx
import {
  createNetworkClient,
  NetworkClientProvider,
  useStellarBalance,
  type StellarPublicKey,
} from "stellar-hooks";

const mainnet = createNetworkClient({ network: "mainnet" });
const testnet = createNetworkClient({ network: "testnet" });

function BalanceCard({ address }: { address: StellarPublicKey }) {
  const { xlmBalance, isLoading, error } = useStellarBalance(address);

  if (isLoading) return <p>Loading...</p>;
  if (error) return <p>Error: {error.message}</p>;
  return <p>{xlmBalance?.balance} XLM</p>;
}

export function MultiNetworkBalances({
  mainnetAddress,
  testnetAddress,
}: {
  mainnetAddress: StellarPublicKey;
  testnetAddress: StellarPublicKey;
}) {
  return (
    <>
      <section>
        <h2>Mainnet</h2>
        <NetworkClientProvider client={mainnet}>
          <BalanceCard address={mainnetAddress} />
        </NetworkClientProvider>
      </section>

      <section>
        <h2>Testnet</h2>
        <NetworkClientProvider client={testnet}>
          <BalanceCard address={testnetAddress} />
        </NetworkClientProvider>
      </section>
    </>
  );
}
```

Why this works:

- `createNetworkClient(...)` validates the config and returns a frozen client (`clientKey`, `network`, `config`).
- `NetworkClientProvider` exposes that client and internally seeds a `StellarHooksProvider` with `client.config`.
- Each subtree reads only its nearest provider, so mainnet and testnet requests do not conflict.

## Pattern 3: Nest providers to override a subtree

Providers can be nested. The **nearest provider wins** for hooks inside that subtree. This is useful when most of the app uses one network, but a specific feature needs another.

```tsx
import { StellarProvider, NetworkClientProvider, createNetworkClient } from "stellar-hooks";

const testnet = createNetworkClient({ network: "testnet" });

export function App() {
  return (
    <StellarProvider network="mainnet">
      <MainnetShell />

      {/* This subtree is scoped to testnet, even though the app defaults to mainnet. */}
      <NetworkClientProvider client={testnet}>
        <TestnetTools />
      </NetworkClientProvider>
    </StellarProvider>
  );
}
```

You can also nest `StellarProvider` directly when you want to pass config inline:

```tsx
import { StellarProvider } from "stellar-hooks";

export function App() {
  return (
    <StellarProvider network="mainnet">
      <MainnetArea />

      <StellarProvider network="testnet">
        <TestnetArea />
      </StellarProvider>
    </StellarProvider>
  );
}
```

For reusable or cross-file configuration, prefer `createNetworkClient` + `NetworkClientProvider` so the network config is named, validated once, and easy to share.

## Pattern 4: Custom/private networks

Use `network="custom"` with a `customConfig` (or equivalent config fields) when targeting a private Horizon/Soroban environment. Custom configs must include a Horizon URL, Soroban RPC URL, and network passphrase.

```tsx
import { createNetworkClient, NetworkClientProvider } from "stellar-hooks";

const staging = createNetworkClient({
  network: "custom",
  customConfig: {
    network: "custom",
    horizonUrl: "https://horizon.staging.example.com",
    sorobanRpcUrl: "https://rpc.staging.example.com",
    networkPassphrase: "Staging Network ; 2024",
  },
});

export function StagingPanel() {
  return (
    <NetworkClientProvider client={staging}>
      <StagingDashboard />
    </NetworkClientProvider>
  );
}
```

The same validation applies when you pass custom config directly to `StellarProvider`.

## Selecting a network at runtime

There are two common selection models; pick based on whether you need one active network or several at once.

### A. Single active network (switch in place)

Keep one provider and switch its `network` prop/state. This is the right model when the whole app should follow the user's selection.

```tsx
import { useState } from "react";
import { StellarProvider, type StellarNetwork } from "stellar-hooks";

export function App() {
  const [network, setNetwork] = useState<StellarNetwork>("testnet");

  return (
    <StellarProvider network={network}>
      <NetworkPicker value={network} onChange={setNetwork} />
      <Dashboard />
    </StellarProvider>
  );
}
```

`NetworkProvider` / `useNetworkSwitcher()` can manage the selected network value in UI state, but you still pass that value to `StellarProvider` (or use your own state) so hooks read the correct Stellar config.

### B. Multiple active networks (select per subtree)

Render one provider per active config and choose which client a subtree receives. This is the right model for comparison views, migrations, or admin tools.

```tsx
import { createNetworkClient, NetworkClientProvider, type StellarPublicKey } from "stellar-hooks";

const clients = {
  mainnet: createNetworkClient({ network: "mainnet" }),
  testnet: createNetworkClient({ network: "testnet" }),
} as const;

export function NetworkPane({
  network,
  address,
}: {
  network: keyof typeof clients;
  address: StellarPublicKey;
}) {
  return (
    <NetworkClientProvider client={clients[network]}>
      <BalanceCard address={address} />
    </NetworkClientProvider>
  );
}
```

## Inspecting the active client

Use `useNetworkClient()` when a component needs to know which scoped client it is rendering under:

```tsx
import { useNetworkClient } from "stellar-hooks";

export function NetworkBadge() {
  const client = useNetworkClient();
  if (!client) return null; // not inside a NetworkClientProvider

  return <span title={client.clientKey}>{client.network}</span>;
}
```

For most data access, prefer the normal hooks (`useStellarAccount`, `useStellarBalance`, etc.) and let the provider supply the config.

## Gotchas

- **Nearest provider wins.** Nested providers are intentional overrides; make the boundary obvious in your component tree.
- **Do not share mutable config objects.** `createNetworkClient` freezes the client; treat configs as immutable inputs.
- **Match addresses to networks.** An account funded on testnet may not exist on mainnet (and balances/sequence numbers will differ).
- **Custom networks need full config.** Provide `horizonUrl`, `sorobanRpcUrl`, and `networkPassphrase`.
- **`useNetworkSwitcher()` is not a Stellar config provider.** It only stores a selected network value; use `StellarProvider` / `NetworkClientProvider` to apply a real network config.
- **Separate providers mean separate scopes.** Side-by-side providers are isolated; they do not merge caches or wallet state unless you design them to.
