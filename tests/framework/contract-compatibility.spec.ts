import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { compareContracts } from '../../scripts/check-contract-compatibility.js';

type DocumentOptions = {
  input?: object;
  output?: object;
  inputRef?: object;
  responseCode?: string;
  includeUpdate?: boolean;
  includeExtra?: boolean;
};

const defaultInput = {
  type: 'object',
  additionalProperties: false,
  required: ['amount', 'status'],
  properties: {
    amount: { type: 'integer', minimum: 1 },
    status: { type: 'string', enum: ['pending', 'paid'] },
  },
};
const defaultOutput = {
  type: 'object',
  required: ['id', 'state'],
  properties: {
    id: { type: 'string' },
    state: { type: 'string', enum: ['pending', 'paid'] },
  },
};

function document({
  input = defaultInput,
  output = defaultOutput,
  inputRef = { $ref: '#/components/schemas/CreateOrder' },
  responseCode = '201',
  includeUpdate = true,
  includeExtra = false,
}: DocumentOptions = {}) {
  return {
    openapi: '3.1.0',
    info: { title: 'Compatibility test', version: '0.1.0' },
    paths: {
      '/health': { get: { responses: { '204': { description: 'Ready' } } } },
      ...(includeUpdate
        ? {
            '/orders': {
              post: {
                operationId: 'createOrder',
                requestBody: {
                  required: true,
                  content: { 'application/json': { schema: inputRef } },
                },
                responses: {
                  [responseCode]: {
                    description: 'Created',
                    content: {
                      'application/json': {
                        schema: { $ref: '#/components/schemas/Order' },
                      },
                    },
                  },
                },
              },
            },
          }
        : {}),
      ...(includeExtra
        ? { '/catalog': { get: { responses: { '204': { description: 'Empty' } } } } }
        : {}),
    },
    components: { schemas: { CreateOrder: input, Order: output } },
  };
}

test('accepts the unchanged independent marketplace contract', async () => {
  const baseline: unknown = JSON.parse(
    await readFile(new URL('../../contracts/openapi.json', import.meta.url), 'utf8'),
  );

  expect(compareContracts(baseline, structuredClone(baseline))).toEqual([]);
});

test('permits a new operation, optional request field, wider request enum and narrower response enum', () => {
  const candidate = document({
    includeExtra: true,
    input: {
      ...defaultInput,
      properties: {
        ...defaultInput.properties,
        source: { type: 'string' },
        status: { type: 'string', enum: ['pending', 'paid', 'cancelled'] },
      },
    },
    output: {
      ...defaultOutput,
      properties: {
        ...defaultOutput.properties,
        state: { type: 'string', enum: ['paid'] },
        detail: { type: 'string' },
      },
    },
  });

  expect(compareContracts(document(), candidate)).toEqual([]);
});

test('blocks operation and documented response status removals', () => {
  expect(compareContracts(document(), document({ includeUpdate: false }))).toContainEqual({
    kind: 'breaking',
    location: 'POST /orders',
    message: 'Operation or path removed',
  });
  expect(compareContracts(document(), document({ responseCode: '200' }))).toContainEqual({
    kind: 'breaking',
    location: 'POST /orders response 201',
    message: 'Documented response status removed',
  });
});

test('detects required request additions, incompatible primitive types and stricter bounds', () => {
  const candidate = document({
    input: {
      ...defaultInput,
      required: ['amount', 'status', 'source'],
      properties: {
        amount: { type: 'integer', minimum: 2 },
        status: { type: 'boolean' },
        source: { type: 'string' },
      },
    },
  });

  expect(compareContracts(document(), candidate)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'breaking', message: 'Request property became required' }),
      expect.objectContaining({ kind: 'breaking', message: 'Incompatible request bounds' }),
      expect.objectContaining({
        kind: 'breaking',
        message: 'Incompatible request type: string → boolean',
      }),
    ]),
  );
});

test('detects disappearing required response fields, narrower request enums and wider response enums', () => {
  const candidate = document({
    input: {
      ...defaultInput,
      properties: {
        ...defaultInput.properties,
        status: { type: 'string', enum: ['pending'] },
      },
    },
    output: {
      ...defaultOutput,
      required: ['state'],
      properties: { state: { type: 'string', enum: ['pending', 'paid', 'cancelled'] } },
    },
  });

  expect(compareContracts(document(), candidate)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'breaking', message: 'Incompatible request enum values' }),
      expect.objectContaining({ kind: 'breaking', message: 'Incompatible response enum values' }),
      expect.objectContaining({
        kind: 'breaking',
        message: 'Required response property is no longer guaranteed',
      }),
    ]),
  );
});

test('handles integer/number containment in the correct direction', () => {
  const old = document({ input: { type: 'integer' }, output: { type: 'number' } });
  const compatible = document({ input: { type: 'number' }, output: { type: 'integer' } });

  expect(compareContracts(old, compatible)).toEqual([]);
  expect(compareContracts(compatible, old)).toHaveLength(2);
});

test('guards response additions when old clients explicitly prohibit extra fields', () => {
  const old = document({ output: { ...defaultOutput, additionalProperties: false } });
  const next = document({
    output: {
      ...defaultOutput,
      additionalProperties: false,
      properties: { ...defaultOutput.properties, extra: { type: 'string' } },
    },
  });

  expect(compareContracts(old, next)).toContainEqual(
    expect.objectContaining({
      kind: 'breaking',
      message: 'Property is not accepted by the old response schema',
    }),
  );
});

test('rejects unresolved and malformed local pointers', () => {
  expect(
    compareContracts(document(), document({ inputRef: { $ref: '#/components/schemas/Missing' } })),
  ).toContainEqual(
    expect.objectContaining({
      kind: 'invalid',
      message: 'Unresolved local reference: #/components/schemas/Missing',
    }),
  );
  expect(
    compareContracts(
      document(),
      document({ inputRef: { $ref: '#/components/schemas/Create~2Order' } }),
    ),
  ).toContainEqual(
    expect.objectContaining({ kind: 'invalid', message: 'Malformed JSON Pointer escape' }),
  );
});

test('does not pass identical malformed input or malformed components', () => {
  const malformed = { openapi: '3.1.0', info: { title: 'Broken', version: '0.1' }, paths: null };
  expect(compareContracts(malformed, malformed)).toEqual([
    expect.objectContaining({ kind: 'invalid', location: 'baseline paths' }),
    expect.objectContaining({ kind: 'invalid', location: 'candidate paths' }),
  ]);
  expect(compareContracts(document(), { ...document(), components: null })).toContainEqual(
    expect.objectContaining({ kind: 'invalid', location: 'candidate components' }),
  );
});

test('requires review rather than claiming support for unions and external references', () => {
  expect(
    compareContracts(document(), document({ input: { type: 'object', oneOf: [defaultInput] } })),
  ).toContainEqual(
    expect.objectContaining({ kind: 'review', message: expect.stringContaining('oneOf') }),
  );
  expect(
    compareContracts(
      document(),
      document({ inputRef: { $ref: 'https://example.com/spec.json#/Input' } }),
    ),
  ).toContainEqual(
    expect.objectContaining({
      kind: 'review',
      message: expect.stringContaining('Only local JSON Pointer'),
    }),
  );
});

test('rejects malformed references even in unused response components', () => {
  const base = document();
  const next = {
    ...base,
    components: {
      ...base.components,
      responses: { Broken: { $ref: '#/components/responses/Missing' } },
    },
  };

  expect(compareContracts(base, next)).toContainEqual({
    kind: 'invalid',
    location: 'candidate responses Broken',
    message: 'Unresolved local reference: #/components/responses/Missing',
  });
});

test('resolves escaped JSON Pointer segments in nested schemas', () => {
  const wrapped = document({
    inputRef: { $ref: '#/components/schemas/CreateOrder/properties/payment~1data' },
    input: {
      type: 'object',
      properties: { 'payment/data': defaultInput },
    },
  });

  expect(compareContracts(document(), wrapped)).toEqual([]);
});
