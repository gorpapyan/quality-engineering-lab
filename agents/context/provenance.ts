import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  evidenceSchema,
  investigation,
  planSchema,
  proposalSchema,
  requirementsSchema,
} from './artifacts.ts';

const artifacts = {
  requirements: { schema: requirementsSchema, origin: 'host-input' },
  plan: { schema: planSchema, origin: 'agent-output' },
  proposal: { schema: proposalSchema, origin: 'agent-output' },
  finding: { schema: investigation, origin: 'agent-output' },
  evidence: { schema: evidenceSchema.min(1), origin: 'validation-hook' },
} as const;

type Kind = keyof typeof artifacts;

const projections = {
  analyst: { purpose: 'risk-analysis', kinds: ['requirements'] },
  engineer: { purpose: 'test-proposal', kinds: ['plan'] },
  investigator: { purpose: 'failure-classification', kinds: ['evidence'] },
  maintainer: { purpose: 'authorized-repair', kinds: ['proposal', 'finding', 'plan'] },
  reviewer: { purpose: 'proposal-review', kinds: ['proposal', 'plan'] },
} as const satisfies Record<string, { purpose: string; kinds: readonly Kind[] }>;

type Role = keyof typeof projections;
const maxContextBytes = 256 * 1024;
const maxRequirementsBytes = 128 * 1024;
const envelopeSchema = z.strictObject({
  id: z.uuidv4(),
  runId: z.uuidv4(),
  version: z.literal(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  kind: z.enum(['requirements', 'plan', 'proposal', 'finding', 'evidence']),
  origin: z.enum(['host-input', 'agent-output', 'validation-hook']),
  classification: z.literal('role-scoped'),
  role: z.enum(['analyst', 'engineer', 'investigator', 'maintainer', 'reviewer']),
  purpose: z.enum([
    'risk-analysis',
    'test-proposal',
    'failure-classification',
    'authorized-repair',
    'proposal-review',
  ]),
  payload: z.string().min(1).max(maxContextBytes),
});
type Envelope = Readonly<z.infer<typeof envelopeSchema>>;

function invalid(): never {
  throw new Error('invalid-agent-context');
}

function digest(payload: string): string {
  return createHash('sha256').update(payload).digest('hex');
}

function byteLimit(kind: Kind): number {
  return kind === 'requirements' ? maxRequirementsBytes : maxContextBytes;
}

function isRole(role: unknown): role is Role {
  return typeof role === 'string' && Object.hasOwn(projections, role);
}

function allowed(role: Role, kind: Kind): boolean {
  const kinds: readonly Kind[] = projections[role].kinds;
  return kinds.includes(kind);
}

// Only the trusted coordinator can access this run's issuer. Provenance describes the
// host-validated source and permitted recipient, not the truth or safety of free text.
// Version identifies the envelope schema, not a source revision. SHA-256 binds the
// exact validated artifact payload; the digest is not a signature.
export function createContextBoundary(runId: string): {
  issueContext: (role: Role, kind: Kind, source: unknown) => Envelope;
  admitContext: (role: unknown, input: unknown) => Readonly<Record<string, unknown>>;
} {
  if (!z.uuidv4().safeParse(runId).success) invalid();
  const issued = new WeakSet<object>();
  function issueContext(role: Role, kind: Kind, source: unknown): Envelope {
    if (!isRole(role) || !allowed(role, kind)) invalid();
    const parsed = artifacts[kind].schema.safeParse(source);
    if (!parsed.success) invalid();
    const payload = JSON.stringify(parsed.data);
    if (Buffer.byteLength(payload, 'utf8') > byteLimit(kind)) invalid();
    const envelope: Envelope = Object.freeze({
      id: randomUUID(),
      runId,
      version: 1,
      digest: digest(payload),
      kind,
      origin: artifacts[kind].origin,
      classification: 'role-scoped',
      role,
      purpose: projections[role].purpose,
      payload,
    });
    issued.add(envelope);
    return envelope;
  }

  function admitContext(role: unknown, input: unknown): Readonly<Record<string, unknown>> {
    if (!isRole(role)) invalid();
    const policy = projections[role];
    if (!Array.isArray(input) || input.length !== policy.kinds.length) invalid();
    const contexts: readonly unknown[] = input;
    const ids = new Set<string>();
    const values = new Map<Kind, unknown>();
    let payloadBytes = 0;
    const admitted: object[] = [];
    for (const raw of contexts) {
      const parsed = envelopeSchema.safeParse(raw);
      if (!parsed.success) invalid();
      const envelope = parsed.data;
      const { id, kind, payload } = envelope;
      const bytes = Buffer.byteLength(payload, 'utf8');
      payloadBytes += bytes;
      if (
        bytes > byteLimit(kind) ||
        payloadBytes > maxContextBytes ||
        !allowed(role, kind) ||
        envelope.role !== role ||
        envelope.runId !== runId ||
        envelope.purpose !== policy.purpose ||
        envelope.origin !== artifacts[kind].origin ||
        ids.has(id) ||
        values.has(kind) ||
        envelope.digest !== digest(payload)
      )
        invalid();
      let content: unknown;
      try {
        content = JSON.parse(payload);
      } catch {
        invalid();
      }
      const validated = artifacts[kind].schema.safeParse(content);
      if (!validated.success || typeof raw !== 'object' || !raw || !issued.has(raw)) invalid();
      admitted.push(raw);
      ids.add(id);
      values.set(kind, validated.data);
    }
    // A batch is consumed only on complete admission; the coordinator issues fresh envelopes per call.
    for (const raw of admitted) issued.delete(raw);
    // New objects are decoded from the approved artifacts; no envelope or unrelated inputs leave this boundary.
    if (role === 'analyst') return { context: { requirements: values.get('requirements') } };
    return Object.fromEntries(policy.kinds.map((kind) => [kind, values.get(kind)]));
  }
  return { issueContext, admitContext };
}
