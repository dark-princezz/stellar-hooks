# @stellar-hooks/codegen

Generate typed [stellar-hooks](https://github.com/dark-princezz/stellar-hooks) hooks from a Soroban contract spec.

```tsx
// before
const result = await server.simulateTransaction(/* ... */);

// after
import { useTokenBalance } from "./generated/token";

const { data } = useTokenBalance({ id: publicKey }, { refetchInterval: 5_000 });
```

## Install

```bash
npm install --save-dev @stellar-hooks/codegen
# only needed to read .wasm specs
npm install --save-dev @stellar/stellar-sdk
```

## Use

```ts
// stellar-hooks.config.ts
import { defineConfig } from "@stellar-hooks/codegen";

export default defineConfig({
  contracts: [
    {
      name: "token",
      spec: "specs/token.json",
      contractId: "C...",
      functions: { transfer: { mode: "write" } },
    },
  ],
});
```

```bash
stellar-hooks-codegen generate   # one-off
stellar-hooks-codegen watch      # regenerate on spec/config changes
```

Output goes to `src/generated/<contract>.ts` plus a barrel, unless `outDir` or `output` says otherwise.

## What you get

- `use<Contract><Function>(args, options)` per function, backed by `useSorobanRead` (default) or `useSorobanContract` (`mode: "write"`).
- Typed argument interfaces and struct interfaces derived from the spec.
- A `<contract>Contract` metadata object with the mode, inputs and outputs of every generated function.

## Output plugins

```ts
import type { CodegenPlugin } from "@stellar-hooks/codegen";

const cacheReads: CodegenPlugin = {
  name: "cache-wrapper",
  transform: (file) => ({
    ...file,
    contents: file.contents.replaceAll("useSorobanRead", "useCachedSorobanRead"),
  }),
  afterGenerate: async (context) => {
    await context.writeFile("client.ts", "export const client = {};\n");
  },
};
```

## CLI

```
stellar-hooks-codegen [generate] [options]
stellar-hooks-codegen watch [options]

  -c, --config <path>   Config file (default: stellar-hooks.config.* in --cwd)
      --cwd <path>      Directory to resolve the config from
      --dry-run         Validate and render without writing files
  -q, --quiet           Only print errors
  -h, --help            Show help
  -v, --version         Show the version
```

Full documentation: [docs/guides/codegen.md](https://github.com/dark-princezz/stellar-hooks/blob/main/docs/guides/codegen.md).

## License

MIT
