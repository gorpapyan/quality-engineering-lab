import { expect, test } from '@playwright/test';

import { createContextBoundary } from '../../agents/context/provenance.ts';
import { coordinate, type AgentRequest, type Hooks } from '../../agents/coordinator.ts';

const requirements = [{ id: 'REQ-1', text: 'Persist one order.' }];
const plan = {
  risks: [{ id: 'R-1', requirement: 'REQ-1', claim: 'Order is persisted' }],
  questions: [],
};
const proposal = {
  edits: [{ path: 'tests/ui/order.spec.ts', content: 'test evidence' }],
  riskIds: ['R-1'],
};
const evidence = [{ id: 'E-1', message: 'Expected fixture not found' }];
const finding = {
  classification: 'test-defect',
  evidenceIds: ['E-1'],
  confidence: 'confirmed',
  rationale: 'Fixture missing',
};
const approve: Hooks['approve'] = ({ digest }) => Promise.resolve({ approved: true, digest });

test('provider receives only exact stage projection and never receives protected host evidence', async () => {
  const seen: AgentRequest[] = [];
  let validations = 0;
  const protectedCanary = 'protected-host-evidence-not-for-providers';
  const result = await coordinate(
    { requirements, existingEvidence: [{ id: 'E-2', message: protectedCanary }] },
    {
      propose: (request) => {
        seen.push(request);
        return Promise.resolve(
          {
            analyst: plan,
            engineer: proposal,
            investigator: finding,
            maintainer: proposal,
            reviewer: { verdict: 'accept', findings: [] },
          }[request.role],
        );
      },
    },
    {
      approve,
      validate: () =>
        Promise.resolve(
          ++validations === 1
            ? { status: 'fail', classification: 'test-defect', evidence }
            : { status: 'pass' },
        ),
    },
  );
  expect(result.status).toBe('approved-proposal');
  expect(seen).toEqual([
    { role: 'analyst', data: { context: { requirements } } },
    { role: 'engineer', data: { plan } },
    { role: 'investigator', data: { evidence } },
    { role: 'maintainer', data: { proposal, finding, plan } },
    { role: 'reviewer', data: { proposal, plan } },
  ]);
  expect(JSON.stringify({ seen, result })).not.toContain(protectedCanary);
});

test('admission rejects missing, duplicate, forged, tampered, oversized, or misrouted envelopes', () => {
  const { issueContext, admitContext } = createContextBoundary(
    '55cec4dd-c11f-48f9-b070-76a344f3c9dc',
  );
  const issued = issueContext('reviewer', 'proposal', proposal);
  const reviewerPlan = issueContext('reviewer', 'plan', plan);
  const invalid = [
    [],
    [issued],
    [issued, issued],
    [issued, issueContext('reviewer', 'proposal', proposal)],
    [issued, reviewerPlan, reviewerPlan],
    [issued, issueContext('engineer', 'plan', plan)],
    [{ ...issued }, reviewerPlan],
    [{ ...issued, version: 2 }, reviewerPlan],
    [{ ...issued, id: 'order-123' }, reviewerPlan],
    [{ ...issued, origin: 'host-input' }, reviewerPlan],
    [{ ...issued, classification: 'protected' }, reviewerPlan],
    [{ ...issued, purpose: 'risk-analysis' }, reviewerPlan],
    [{ ...issued, unexpected: true }, reviewerPlan],
    [{ ...issued, payload: '{}' }, reviewerPlan],
    [{ ...issued, payload: '❤'.repeat(100_000) }, reviewerPlan],
  ];
  for (const context of invalid) {
    expect(() => admitContext('reviewer', context)).toThrow('invalid-agent-context');
  }
  expect(admitContext('reviewer', [issued, reviewerPlan])).toEqual({ proposal, plan });
  expect(() => issueContext('reviewer', 'requirements', requirements)).toThrow(
    'invalid-agent-context',
  );
  expect(() => issueContext('reviewer', 'proposal', { ...proposal, unauthorized: true })).toThrow(
    'invalid-agent-context',
  );
});

test('rejects unknown roles, cross-run mixing, and replay after successful admission', () => {
  const first = createContextBoundary('55cec4dd-c11f-48f9-b070-76a344f3c9dc');
  const second = createContextBoundary('98d599b6-7bc8-4cf6-a162-85c3ac89bdbc');
  const firstProposal = first.issueContext('reviewer', 'proposal', proposal);
  const firstPlan = first.issueContext('reviewer', 'plan', plan);
  const secondPlan = second.issueContext('reviewer', 'plan', plan);
  expect(() => first.admitContext('toString', [firstProposal, firstPlan])).toThrow(
    'invalid-agent-context',
  );
  expect(() => first.admitContext('reviewer', [firstProposal, secondPlan])).toThrow(
    'invalid-agent-context',
  );
  expect(() => second.admitContext('reviewer', [firstProposal, firstPlan])).toThrow(
    'invalid-agent-context',
  );
  expect(first.admitContext('reviewer', [firstProposal, firstPlan])).toEqual({ proposal, plan });
  expect(() => first.admitContext('reviewer', [firstProposal, firstPlan])).toThrow(
    'invalid-agent-context',
  );
});

test('oversized host context is rejected before any provider invocation', async () => {
  // Control characters are one input character but occupy six bytes each in JSON.
  const oversized = Array.from({ length: 12 }, (_, i) => ({
    id: `REQ-${i}`,
    text: '\u0000'.repeat(2500),
  }));
  // Duplicate IDs are a separate validation gate, not the one exercised here.
  let calls = 0;
  const result = await coordinate(
    { requirements: oversized },
    {
      propose: () => {
        calls++;
        return Promise.resolve(null);
      },
    },
    { approve, validate: () => Promise.resolve({ status: 'pass' }) },
  );
  expect(result).toMatchObject({ status: 'stopped', reason: 'invalid-agent-context' });
  expect(calls).toBe(0);
  expect(result.audit.some((event) => event.event === 'provider-request')).toBe(false);
});

test('duplicate validation evidence never reaches the investigator', async () => {
  const roles: AgentRequest['role'][] = [];
  const result = await coordinate(
    { requirements },
    {
      propose: ({ role }) => {
        roles.push(role);
        return Promise.resolve(role === 'analyst' ? plan : proposal);
      },
    },
    {
      approve,
      validate: () =>
        Promise.resolve({
          status: 'fail',
          classification: 'test-defect',
          evidence: [...evidence, { id: 'E-1', message: 'Different observation, same ID' }],
        }),
    },
  );
  expect(result).toMatchObject({ status: 'stopped', reason: 'unsupported-diagnosis' });
  expect(roles).toEqual(['analyst', 'engineer']);
});
