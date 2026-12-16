import {
  type Attributes,
  type Context,
  type Span,
  SpanStatusCode,
  context,
  propagation,
  trace,
} from '@opentelemetry/api';
import { z } from 'zod';

export type TraceCarrier = Record<string, string>;

const traceCarrierSchema = z.record(z.string(), z.string());

const tracer = trace.getTracer('@op/logging');

export const injectTraceContext = (
  ctx: Context = context.active(),
): TraceCarrier | undefined => {
  const carrier: TraceCarrier = {};
  propagation.inject(ctx, carrier);
  return Object.keys(carrier).length > 0 ? carrier : undefined;
};

export const extractTraceContext = (carrier: unknown): Context => {
  const parsed = traceCarrierSchema.safeParse(carrier);
  return parsed.success
    ? propagation.extract(context.active(), parsed.data)
    : context.active();
};

export const markSpanFailed = (span: Span, error: unknown) => {
  span.recordException(error instanceof Error ? error : String(error));
  span.setStatus({ code: SpanStatusCode.ERROR });
};

export const withSpan = async <T>(
  name: string,
  {
    attributes,
    parent = context.active(),
  }: { attributes?: Attributes; parent?: Context },
  fn: (span: Span) => Promise<T>,
): Promise<T> => {
  const span = tracer.startSpan(name, { attributes }, parent);
  try {
    return await context.with(trace.setSpan(parent, span), () => fn(span));
  } catch (error) {
    markSpanFailed(span, error);
    throw error;
  } finally {
    span.end();
  }
};
