import { InngestTestEngine } from '@inngest/test';
import { Events, inngest } from '@op/events';
import { registerTestTracing } from '@op/logging/testing';
import { trace } from '@opentelemetry/api';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const traceId = '0af7651916cd43dd8448eb211c80319c';
const parentSpanId = 'b7ad6b7169203331';

const traceProbe = inngest.createFunction(
  { id: 'trace-probe' },
  { event: Events.proposalCommentPosted.name },
  async ({ step }) =>
    step.run(
      'read-trace',
      async () => trace.getActiveSpan()?.spanContext().traceId ?? null,
    ),
);

describe('event trace propagation', () => {
  let tracing: ReturnType<typeof registerTestTracing>;

  beforeAll(() => {
    tracing = registerTestTracing();
  });

  afterAll(() => {
    tracing.unregister();
  });

  it('runs the steps of a function inside the trace its event carries', async () => {
    const data = {
      postId: randomUUID(),
      proposalId: randomUUID(),
      authorProfileId: randomUUID(),
      _trace: { traceparent: `00-${traceId}-${parentSpanId}-01` },
    };
    const engine = new InngestTestEngine({
      function: traceProbe,
      events: [{ name: Events.proposalCommentPosted.name, data }],
    });

    const { result } = await engine.execute();

    expect(result).toBe(traceId);
    const invocation = tracing.exporter
      .getFinishedSpans()
      .find((span) => span.name.startsWith('inngest.invocation'));
    expect(invocation?.spanContext().traceId).toBe(traceId);
    expect(invocation?.parentSpanContext?.spanId).toBe(parentSpanId);
  });
});
