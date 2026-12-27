# Tracing (OpenTelemetry) Setup

`stellar-hooks` ships optional OpenTelemetry-friendly tracing helpers from `@stellar-hooks/core`.
You can run with the built-in console exporter for local debugging, or export spans to a local
OpenTelemetry Collector (OTLP/HTTP) and view them in Jaeger/Tempo/etc.

> Tracing is optional. If you don't configure a tracer, hooks run with zero tracing overhead.

## What gets traced

Once you opt in with `configureTracing({ tracer })` or the `tracing` prop on `StellarProvider`,
the library creates spans for high-value operations such as:

- Horizon and Soroban RPC network requests (via the SDK HTTP clients)
- `useStellarQuery` data fetches
- transaction lifecycle stages (`build`, `sign`, `submit`, `confirm`)

Spans include useful attributes (network, operation name, durations/error flags) so you can
correlate UI actions with RPC/Horizon calls.

## 1) Install (app-side) OpenTelemetry packages

The core package does not force an OTel runtime dependency. Install the OTel pieces in your app:

```bash
npm install @opentelemetry/api @opentelemetry/sdk-trace-web @opentelemetry/sdk-trace-base \
  @opentelemetry/exporter-trace-otlp-http @opentelemetry/resources @opentelemetry/semantic-conventions
```

## 2) Create a tracer (browser / React app)

Create a small tracing bootstrap (for example `src/tracing.ts`) and import it once at app startup
(before rendering) so spans are captured from the first hook call.

```ts
// src/tracing.ts
import { diag, DiagConsoleLogger, DiagLogLevel } from '@opentelemetry/api';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

// Optional: verbose OTel diagnostics in dev only
if (import.meta.env?.DEV) {
  diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);
}

const exporter = new OTLPTraceExporter({
  // Local collector (see docker-compose + collector config below)
  url: 'http://localhost:4318/v1/traces',
  // headers: { Authorization: 'Bearer <token>' }, // if your collector requires auth
});

const provider = new WebTracerProvider({
  resource: new Resource({
    [ATTR_SERVICE_NAME]: 'stellar-hooks-demo',
    [ATTR_SERVICE_VERSION]: '0.0.0',
  }),
});

provider.addSpanProcessor(new BatchSpanProcessor(exporter));
provider.register();

export const tracer = provider.getTracer('stellar-hooks-demo');
```

Then enable spans globally (or on a provider):

```tsx
import { configureTracing, StellarProvider } from 'stellar-hooks';
import { tracer } from './tracing';

configureTracing({ tracer });
// or: <StellarProvider network="testnet" tracing={{ tracer }}><App /></StellarProvider>
```

Spans are disabled by default; omitting both options leaves hook behavior unchanged and requires
no OpenTelemetry packages at runtime. Only safe metadata (endpoint kind, HTTP method, origin,
JSON-RPC method, status codes, hook label, and transaction mode) is attached — no keys, headers,
XDR, account addresses, or transaction payloads.

## 3) Run a local collector (working example)

The example below runs an OpenTelemetry Collector that accepts OTLP/HTTP from your browser app on
`http://localhost:4318` and forwards traces to Jaeger over OTLP gRPC.

### `docker-compose.tracing.yml`

```yaml
services:
  jaeger:
    image: jaegertracing/all-in-one:1.57
    ports:
      - "16686:16686" # Jaeger UI
      - "4317:4317"   # OTLP gRPC (collector -> jaeger)

  otel-collector:
    image: otel/opentelemetry-collector-contrib:0.102.0
    command: ["--config=/etc/otelcol/config.yaml"]
    volumes:
      - ./otel-collector-config.yaml:/etc/otelcol/config.yaml:ro
    ports:
      - "4318:4318" # OTLP HTTP (app -> collector)
    depends_on:
      - jaeger
```

### `otel-collector-config.yaml`

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318

processors:
  batch:

exporters:
  otlp/jaeger:
    endpoint: jaeger:4317
    tls:
      insecure: true
  debug:
    verbosity: basic

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlp/jaeger, debug]
```

### Start the collector

```bash
docker compose -f docker-compose.tracing.yml up
```

Open Jaeger at <http://localhost:16686> and search for service `stellar-hooks-demo`.

## 4) CORS note (browser exporters)

Because the browser sends traces directly to the collector, the collector must allow your app origin.
For local development, the simplest setup is to serve the app from `http://localhost:*` and run the
collector on `localhost:4318` (same hostname). If you use a different origin, configure an
OTel collector distribution/proxy that adds CORS headers for the OTLP HTTP receiver.

## 5) Console-only local debugging (no collector)

For quick local debugging without Docker, use a console exporter:

```ts
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { SimpleSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base';

const provider = new WebTracerProvider();
provider.addSpanProcessor(new SimpleSpanProcessor(new ConsoleSpanExporter()));
provider.register();

export const tracer = provider.getTracer('stellar-hooks-dev');
```

## Troubleshooting

- **No spans in Jaeger:** confirm the app imports the tracing bootstrap before hooks run.
- **Browser network errors:** verify `http://localhost:4318/v1/traces` is reachable and CORS allows your origin.
- **Noisy output:** prefer `BatchSpanProcessor` in apps; use `SimpleSpanProcessor` only for local debugging.
- **Production:** sample traces and avoid exporting sensitive data in span attributes.
