# Read-only MCP server (spike)

A small [Model Context Protocol](https://modelcontextprotocol.io) server over stdio that lets an
assistant look things up on Stellar. It is **read-only by construction**: there is no secret-key
handling, `read_contract` only runs `simulateTransaction`, and no transaction is ever signed or
submitted.

| Tool | What it does |
| --- | --- |
| `get_account_balances` | Balances of a `G...` account via Horizon |
| `read_contract` | Simulates a contract method and returns the decoded result |

Both take an optional `network` (`testnet` default, or `mainnet`; also settable with `STELLAR_NETWORK`).

```bash
npm install
npm start          # speaks JSON-RPC on stdin/stdout
```

Register it in an MCP client, for example:

```json
{ "mcpServers": { "stellar-readonly": { "command": "node", "args": ["examples/mcp-readonly-server/server.mjs"] } } }
```

## Limits (it's a spike)

- Hand-rolled JSON-RPC (`initialize`, `ping`, `tools/list`, `tools/call`); no resources/prompts, no
  `@modelcontextprotocol/sdk`.
- `read_contract` sends strings that are valid addresses as addresses and everything else as native
  values; no typed args from contract specs.
- Public RPC endpoints, no rate limiting or caching.
