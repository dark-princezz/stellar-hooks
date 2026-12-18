# Natural-language request → transaction preview

Type a request such as `Send 5 XLM to GA... memo lunch`. The example turns it into an **unsigned**
payment transaction and renders it with `<TransactionPreview />`. The wallet is only asked to sign
after you click **Approve & sign**; **Reject** discards the proposal.

The parser (`src/parseRequest.ts`) is a small regex, not an LLM. Replace it with a model call if you
want — keep the same shape: text in, *proposed* transaction out, human approval before signing.

```bash
npm install
npm run dev
```

Testnet only. Supports native XLM payments with an optional text memo.
