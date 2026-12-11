import { expect, test } from '@playwright/test';

import type { ExecutableRequest } from '../../evals/executable-comparison.ts';
import { liveExecutableProvider } from '../../evals/live-executable-provider.ts';

const model = 'qe-offline-test-model';
const requirement = { id: 'ORD-1', text: 'Replaying an order returns the original order ID.' };
const request: ExecutableRequest = { role: 'baseline', requirement };
const plan = {
  steps: [{ action: 'create-order' }, { action: 'replay-order' }, { action: 'assert-replay-id' }],
};
const bounds = {
  approved: true,
  model,
  maxHttpCalls: 8,
  maxRequestBytes: 16_000,
  maxResponseBytes: 12_000,
  maxArtifactBytes: 2_048,
  maxInputTokens: 500,
  maxOutputTokens: 600,
  maxOutputTokensPerProposal: 100,
  proposalTimeoutMs: 1_000,
  totalTimeMs: 5_000,
};
const tokenCount = (n = 80): Response =>
  Response.json({ object: 'response.input_tokens', input_tokens: n });

function response(text: string, changes: Record<string, unknown> = {}): Response {
  return Response.json({
    object: 'response',
    model,
    status: 'completed',
    usage: { input_tokens: 80, output_tokens: 40 },
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text }],
      },
    ],
    ...changes,
  });
}

function mock(...answers: (() => Response | Promise<Response>)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    const next = answers.shift();
    if (!next) throw new Error('Unscripted fake request');
    return next();
  };
  return { calls, fetch };
}

function requestJson(request: RequestInit | undefined): unknown {
  if (typeof request?.body !== 'string') throw new Error('Expected a JSON request body');
  return JSON.parse(request.body);
}

test('counts the same prompt before generation and keeps tools and storage disabled', async () => {
  const transport = mock(tokenCount, () => response(JSON.stringify(plan)));
  const provider = liveExecutableProvider({ approval: bounds, fetch: transport.fetch });

  await expect(provider.propose(request, new AbortController().signal)).resolves.toEqual(plan);
  expect(provider.mode).toBe('injected');
  expect(transport.calls.map(({ url }) => url)).toEqual([
    'https://api.openai.com/v1/responses/input_tokens',
    'https://api.openai.com/v1/responses',
  ]);
  const first = requestJson(transport.calls[0]?.init);
  expect(first).toMatchObject({
    model,
    input: JSON.stringify(request),
    tools: [],
    truncation: 'disabled',
  });
  expect(transport.calls[1]?.init).toMatchObject({
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
  });
  expect(requestJson(transport.calls[1]?.init)).toMatchObject({
    model,
    input: JSON.stringify(request),
    max_output_tokens: 100,
    tools: [],
    tool_choice: 'none',
    store: false,
    stream: false,
    background: false,
  });
  expect(provider.usage()).toMatchObject({
    httpCalls: 2,
    inputTokensReserved: 80,
    outputTokensReserved: 100,
    verifiedInputTokens: 80,
    verifiedOutputTokens: 40,
  });
});

test('rejects a non-approved adapter before transport use', () => {
  const transport = mock();
  expect(() =>
    liveExecutableProvider({ approval: { ...bounds, approved: false }, fetch: transport.fetch }),
  ).toThrow('approval-required');
  expect(transport.calls).toHaveLength(0);
});

test('does not send unknown request data or another role’s artifacts', async () => {
  const transport = mock();
  const provider = liveExecutableProvider({ approval: bounds, fetch: transport.fetch });
  const unscoped = { ...request, rubric: { expected: 'not for model' } };
  await expect(provider.propose(unscoped, new AbortController().signal)).rejects.toThrow(
    'invalid-request',
  );
  await expect(
    provider.propose({ role: 'planner', requirement }, new AbortController().signal),
  ).rejects.toThrow('invalid-request');
  expect(transport.calls).toHaveLength(0);
});

test('blocks generation when preflight reports more input tokens than approved', async () => {
  const transport = mock(() => tokenCount(101));
  const provider = liveExecutableProvider({
    approval: { ...bounds, maxInputTokens: 100 },
    fetch: transport.fetch,
  });

  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  expect(transport.calls).toHaveLength(1);
  expect(provider.usage().inputTokensReserved).toBe(0);
});

test('caps total calls and never refunds uncertain generation output allowance', async () => {
  const transport = mock(tokenCount, () =>
    Promise.reject(new Error('untrusted network diagnostic')),
  );
  const provider = liveExecutableProvider({
    approval: { ...bounds, maxOutputTokens: 100 },
    fetch: transport.fetch,
  });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    /^network-error$/u,
  );
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  expect(transport.calls).toHaveLength(2);
  expect(provider.usage()).toMatchObject({ outputTokensReserved: 100, verifiedOutputTokens: 0 });
});

test('counts both preflight and generation against the shared HTTP call limit', async () => {
  const transport = mock(tokenCount, () => response(JSON.stringify(plan)));
  const provider = liveExecutableProvider({
    approval: { ...bounds, maxHttpCalls: 3 },
    fetch: transport.fetch,
  });
  await provider.propose(request, new AbortController().signal);
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  expect(transport.calls).toHaveLength(2);
});

test('rejects oversized serialized requests before dispatch', async () => {
  const transport = mock();
  const provider = liveExecutableProvider({
    approval: { ...bounds, maxRequestBytes: 100 },
    fetch: transport.fetch,
  });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  expect(transport.calls).toHaveLength(0);
});

test('stops buffering when the response envelope exceeds the shared byte budget', async () => {
  const transport = mock(tokenCount, () => response('x'.repeat(2_048)));
  const provider = liveExecutableProvider({
    approval: { ...bounds, maxResponseBytes: 1_024 },
    fetch: transport.fetch,
  });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  expect(provider.usage().responseBytesObserved).toBeGreaterThan(1_024);
});

test('rejects provider usage that disagrees with the token preflight and seals the provider', async () => {
  const transport = mock(tokenCount, () =>
    response(JSON.stringify(plan), {
      usage: { input_tokens: 81, output_tokens: 40 },
    }),
  );
  const provider = liveExecutableProvider({ approval: bounds, fetch: transport.fetch });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    'budget-exceeded',
  );
  expect(transport.calls).toHaveLength(2);
});

function indefinitelyPending(): Promise<Response> {
  return new Promise(() => undefined);
}

test('times out even if the injected transport fails to honor cancellation', async () => {
  const transport = mock(indefinitelyPending);
  const provider = liveExecutableProvider({
    approval: { ...bounds, proposalTimeoutMs: 25 },
    fetch: transport.fetch,
  });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    /^timeout$/u,
  );
  expect(transport.calls[0]?.init.signal?.aborted).toBe(true);
  expect(transport.calls).toHaveLength(1);
});

test('honors explicit caller abort without starting a request', async () => {
  const transport = mock();
  const provider = liveExecutableProvider({ approval: bounds, fetch: transport.fetch });
  await expect(provider.propose(request, AbortSignal.abort())).rejects.toThrow(/^cancelled$/u);
  expect(transport.calls).toHaveLength(0);
});

test('handles refusals and incomplete output without returning raw content', async () => {
  const transport = mock(
    tokenCount,
    () =>
      response('', {
        output: [
          { type: 'message', content: [{ type: 'refusal', refusal: 'provider text not shown' }] },
        ],
      }),
    tokenCount,
    () => response('truncated private input', { status: 'incomplete' }),
  );
  const provider = liveExecutableProvider({ approval: bounds, fetch: transport.fetch });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    /^refused$/u,
  );
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    /^incomplete$/u,
  );
});

test('rejects malformed JSON and rejects tool-like declarative steps', async () => {
  const transport = mock(
    tokenCount,
    () => response('invalid JSON with provider content'),
    tokenCount,
    () => response(JSON.stringify({ steps: [...plan.steps, { action: 'execute' }] })),
  );
  const provider = liveExecutableProvider({ approval: bounds, fetch: transport.fetch });
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    /^invalid-response$/u,
  );
  await expect(provider.propose(request, new AbortController().signal)).rejects.toThrow(
    /^invalid-response$/u,
  );
});
