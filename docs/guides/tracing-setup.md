# Tracing setup with a local collector

> **Last verified:** stellar-hooks v0.2.0 (2026-12-22)

`stellar-hooks` does not ship an exporter. It emits hook logs through a pluggable
`HookLogger` and runs transaction submissions through a middleware pipeline, so you
can map either (or both) onto OpenTelemetry spans and send them to a local
collector.

This guide sets up:

1. an OpenTelemetry Collector receiving OTLP on `localhost:4317` (gRPC) and
   `localhost:4318` (HTTP),
2. a React browser app exporting spans to the collector, and
3. transaction and hook-log spans from `stellar-hooks`.

## 1. Start a local collector

The sample config is at
[`examples/tracing/otel-collector-config.yaml`](../../examples/tracing/otel-collector-config.yaml).
It accepts OTLP over gRPC and HTTP (with CORS for local browser apps), batches
spans, and prints them with the `debug` exporter.

From the repository root:

```powershell
docker run --rm -p 4317:4317 -p 4318:4318 `
  -v "${PWD}/examples/tracing/otel-collector-config.yaml:/etc/otelcol-contrib/config.yaml" `
  otel/opentelemetry-collector-contrib:latest
```

On macOS or Linux, the equivalent mount is
`-v "$(pwd)/examples/tracing/otel-collector-config.yaml:/etc/otelcol-contrib/config.yaml"`.

Leave the collector running. Every span it receives is printed to the terminal
as a `LogRecord`/`ResourceSpans` block.

## 2. Install OpenTelemetry in your app

```bash
npm install @opentelemetry/api \
  @opentelemetry/sdk-trace-web \
  @opentelemetry/sdk-trace-base \
  @opentelemetry/exporter-trace-otlp-http \
  @opentelemetry/resources \
  @opentelemetry/semantic-conventions
```

These examples use the OpenTelemetry JS 2.x `spanProcessors` API. If you are on
1.x, use `new Resource(...)` and `provider.addSpanProcessor(...)` instead.

## 3. Register the tracer provider

Create `src/tracing.ts` and import it once at the top of your entry file
(`src/main.tsx`), before rendering the app:

```ts
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web'
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions'

const provider = new WebTracerProvider({
  resource: resourceFromAttributes({
    [ATTR_SERVICE_NAME]: 'stellar-hooks-app',
  }),
  spanProcessors: [
    new BatchSpanProcessor(
      new OTLPTraceExporter({
        url: 'http://localhost:4318/v1/traces',
      }),
    ),
  ],
})

provider.register()
```

The `BatchSpanProcessor` flushes on an interval, so give the app a few seconds
before checking the collector output.

## 4. Trace transaction submissions

Register a middleware that wraps `next()` in an active span. The span records the
network, submission mode, errors, and duration:

```ts
import { context, trace, SpanStatusCode } from '@opentelemetry/api'
import {
  registerTransactionMiddleware,
  type TransactionMiddleware,
} from 'stellar-hooks'

const tracer = trace.getTracer('stellar-hooks')

const tracingMiddleware: TransactionMiddleware = async (ctx, next) => {
  const span = tracer.startSpan(`stellar-hooks.transaction.${ctx.mode ?? 'classic'}`, {
    attributes: {
      'stellar.network_passphrase': ctx.networkPassphrase,
      'stellar.mode': ctx.mode ?? 'classic',
    },
  })

  return context.with(trace.setSpan(context.active(), span), async () => {
    try {
      await next()
      span.setStatus({ code: SpanStatusCode.OK })
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      span.recordException(err)
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message })
      throw error
    } finally {
      span.end()
    }
  })
}

registerTransactionMiddleware(tracingMiddleware)
```

Call `unregisterTransactionMiddleware(tracingMiddleware)` when you no longer need
the instrumentation, for example during hot reload or tests.

## 5. Forward hook logs to spans

Adapt `HookLogger` to OpenTelemetry. Log entries become events on the currently
active span, or short standalone spans when no parent span exists:

```ts
import { trace, SpanStatusCode, type Attributes } from '@opentelemetry/api'
import type { HookLogger } from 'stellar-hooks'

const tracer = trace.getTracer('stellar-hooks')

function record(level: 'debug' | 'info' | 'warn' | 'error', message: string, ctx?: unknown) {
  const context = (ctx ?? {}) as Record<string, unknown>
  const hook = typeof context.hook === 'string' ? context.hook : 'unknown'
  const attributes: Attributes = {
    'log.level': level,
    'log.message': message,
    'stellar_hooks.hook': hook,
  }

  const active = trace.getActiveSpan()
  if (active) {
    active.addEvent(message, attributes)
    if (level === 'error') {
      active.setStatus({ code: SpanStatusCode.ERROR, message })
    }
    return
  }

  const span = tracer.startSpan(`stellar-hooks.log.${hook}`, { attributes })
  if (level === 'error') {
    span.setStatus({ code: SpanStatusCode.ERROR, message })
  }
  span.end()
}

export const tracingLogger: HookLogger = {
  debug: (message, ctx) => record('debug', message, ctx),
  info: (message, ctx) => record('info', message, ctx),
  warn: (message, ctx) => record('warn', message, ctx),
  error: (message, ctx) => record('error', message, ctx),
}
```

Wire it into the provider. Set the global level to `info` or higher to avoid
sending every debug message to the collector:

```tsx
import { StellarProvider, type HookLoggingConfig } from 'stellar-hooks'
import { tracingLogger } from './tracing-logger'

const logging: HookLoggingConfig = {
  logger: tracingLogger,
  level: 'info',
  hooks: {
    usePayment: 'debug',
  },
}

<StellarProvider network="testnet" logging={logging}>
  <App />
</StellarProvider>
```

Outside React, call `configureHookLogging(logging)` once during startup.

## 6. Verify the export

1. Keep the collector terminal visible.
2. Load the app and trigger a transaction or a query hook.
3. Confirm spans appear in the collector output, for example:

```text
Span #0
    Trace ID       : 4f1c...
    Span ID        : 9a2b...
    Name           : stellar-hooks.transaction.classic
    Attributes     : stellar.mode: classic
                     stellar.network_passphrase: Test SDF Network ; September 2015
    Status         : Ok
```

To inspect traces in a UI instead of terminal output, replace the `debug`
exporter in the collector config with `otlp` or `otlphttp` pointing at Jaeger,
Tempo, or another backend.

## Production notes

- **Do not point browser apps at a collector accepting traffic from the public
  internet.** Run a small backend proxy or gateway that accepts authenticated
  OTLP and forwards to your collector.
- **Browser CORS:** the receiver must allow the app origin. The sample config
  allows `http://localhost:*` for local development; restrict it in production.
- **Sensitive data:** debug entries can contain transaction hashes, RPC URLs and
  account addresses. `stellar-hooks` redacts signatures, secret seeds and signed
  XDR from its own logs, but review your span attributes before exporting them to
  a third party. See [Log redaction](./log-redaction.md).
- **Sampling:** `BatchSpanProcessor` sends all finished spans by default. Add a
  sampler in the provider options or in the collector for high-traffic apps.
