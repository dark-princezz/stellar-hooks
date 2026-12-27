export type SpanAttributeValue = string | number | boolean;
export type SpanAttributes = Record<string, SpanAttributeValue>;

export interface TracingSpan {
  setAttribute?(key: string, value: SpanAttributeValue): unknown;
  setAttributes?(attributes: SpanAttributes): unknown;
  setStatus?(status: { code: number; message?: string }): unknown;
  recordException?(exception: Error): unknown;
  end(): void;
}

export interface Tracer {
  startSpan(name: string, options?: { attributes?: SpanAttributes }): TracingSpan;
}

export interface TracingConfig {
  tracer: Tracer;
  attributes?: SpanAttributes | undefined;
}

export const SPAN_STATUS_UNSET = 0;
export const SPAN_STATUS_OK = 1;
export const SPAN_STATUS_ERROR = 2;

export const SPAN_NAMES = {
  query: "stellar-hooks.query",
  txBuild: "stellar-hooks.tx.build",
  txSign: "stellar-hooks.tx.sign",
  txSubmit: "stellar-hooks.tx.submit",
  txConfirm: "stellar-hooks.tx.confirm",
  rpcRequest: "stellar-hooks.rpc.request",
  horizonRequest: "stellar-hooks.horizon.request",
} as const;

let activeConfig: TracingConfig | undefined;

export function configureTracing(config: TracingConfig | undefined): void {
  activeConfig = config;
}

export function getTracingConfig(): TracingConfig | undefined {
  return activeConfig;
}

export function startSpan(name: string, attributes: SpanAttributes = {}): TracingSpan | null {
  const config = activeConfig;
  if (!config) return null;

  const merged = { ...config.attributes, ...attributes };
  const options = Object.keys(merged).length > 0 ? { attributes: merged } : undefined;
  try {
    return options ? config.tracer.startSpan(name, options) : config.tracer.startSpan(name);
  } catch {
    return null;
  }
}

export function recordSpanError(span: TracingSpan, error: unknown): void {
  const errorType = error instanceof Error ? error.name || "Error" : "Error";
  span.setAttribute?.("error.type", errorType);
  span.setStatus?.({ code: SPAN_STATUS_ERROR });
  try {
    span.recordException?.(new Error(errorType));
  } catch {
    return;
  }
}

function safeCall(fn: () => unknown): void {
  try {
    fn();
  } catch {
    return;
  }
}

export function endSpanOk(span: TracingSpan | null): void {
  if (!span) return;
  safeCall(() => span.setStatus?.({ code: SPAN_STATUS_OK }));
  safeCall(() => span.end());
}

export function endSpanError(span: TracingSpan | null, error: unknown): void {
  if (!span) return;
  safeCall(() => recordSpanError(span, error));
  safeCall(() => span.end());
}

export async function withSpan<T>(
  name: string,
  attributes: SpanAttributes,
  operation: () => Promise<T>,
): Promise<T> {
  const span = startSpan(name, attributes);
  if (!span) return operation();

  try {
    const result = await operation();
    endSpanOk(span);
    return result;
  } catch (error) {
    endSpanError(span, error);
    throw error;
  }
}

export function safeRequestOrigin(url: string | undefined, baseURL?: string): string | undefined {
  if (!url && !baseURL) return undefined;
  try {
    return new URL(url ?? "", baseURL).origin;
  } catch {
    return undefined;
  }
}

const RPC_METHOD = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function safeRpcMethod(data: unknown): string | undefined {
  let payload: unknown = data;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      return undefined;
    }
  }
  if (!payload || typeof payload !== "object") return undefined;
  const method = (payload as { method?: unknown }).method;
  return typeof method === "string" && method.length <= 64 && RPC_METHOD.test(method)
    ? method
    : undefined;
}
