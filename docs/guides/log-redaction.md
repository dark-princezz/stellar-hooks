# Log redaction

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

Debug logging (`enableDebugLogging()`) masks sensitive data by default: values under keys such as
`signature`, `signedXdr`, `xdr`, `secret`, `seed`, `payload`, `authorization`, Stellar secret seeds
(`S...`), and any other long base64 blob (signed or unsigned XDR) print as `[REDACTED]`.

To see raw payloads while debugging locally:

```ts
import { setLogRedaction } from "stellar-hooks";

setLogRedaction(false); // re-enable with setLogRedaction(true)
```

Use `redactSensitive(value)` to scrub your own objects before logging them.
