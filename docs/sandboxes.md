# One-Click CodeSandbox & StackBlitz Templates

Try `stellar-hooks` live in your browser without cloning or setting up a local project.

- **Try Online**: [StackBlitz](https://stackblitz.com/github/dark-princezz/stellar-hooks/tree/main/examples/try-online) | [CodeSandbox](https://codesandbox.io/s/github/dark-princezz/stellar-hooks/tree/main/examples/try-online)
- **Multisig Signing Flow**: [StackBlitz](https://stackblitz.com/github/dark-princezz/stellar-hooks/tree/main/examples/multisig-signing-flow) | [CodeSandbox](https://codesandbox.io/s/github/dark-princezz/stellar-hooks/tree/main/examples/multisig-signing-flow)

## Programmatic Access

You can also fetch template links programmatically in your application:

```ts
import { getSandboxUrls } from "stellar-hooks";

const urls = getSandboxUrls("tryOnline"); // or "multisigSigningFlow"
console.log(urls?.stackblitzUrl, urls?.codesandboxUrl);
```
