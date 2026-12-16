import { coordinate, roleSchemaFingerprint } from '../agents/coordinator.ts';
import type { Role } from '../agents/coordinator.ts';
import { coordinatorPolicyRevision } from '../agents/guardrails/coordinator-policy.ts';
import { traceEventSchema, traceEventInputSchema } from '../agents/observability/events.ts';
import type { TraceEvent, TraceEventInput } from '../agents/observability/events.ts';
import { getPrompt } from '../agents/prompts/registry.ts';
import { failedGate, fixtures, outputs, requirements } from './trace-fixture-dataset.ts';
import type { Fixture } from './trace-fixture-dataset.ts';
import {
  assertReviewedTraceFixtures,
  matchesReviewedTraceResults,
} from './trace-fixture-manifest.ts';
import {
  replayFixtureTrace,
  traceManifestSchema,
  tracePromptManifestSha256,
} from './trace-replay.ts';

const fixtureUuid = '00000000-0000-4000-8000-000000000001';

export function buildFixtureManifest(
  sourceRevision: string,
  datasetSha256: string,
  runnerSha256: string,
  rubricSha256: string,
): ReturnType<typeof traceManifestSchema.parse> {
  const fingerprints = {
    analyst: roleSchemaFingerprint('analyst'),
    engineer: roleSchemaFingerprint('engineer'),
    reviewer: roleSchemaFingerprint('reviewer'),
    investigator: roleSchemaFingerprint('investigator'),
    maintainer: roleSchemaFingerprint('maintainer'),
  };
  return traceManifestSchema.parse({
    version: 1,
    sourceRevision,
    datasetSha256,
    runnerSha256,
    rubricSha256,
    policyRevision: coordinatorPolicyRevision,
    promptManifestSha256: tracePromptManifestSha256,
    schemaSha256ByRole: fingerprints,
  });
}

const response = (fixture: Fixture, role: Role): unknown =>
  fixture.overrides?.[role] ?? outputs[role];

// The expected decision sequence belongs to a separate fixture. Never construct it from observed trace.
function expectedEvents(fixture: Fixture): TraceEvent[] {
  const events: TraceEvent[] = [];
  let calls = 0;
  let outputBytes = 0;
  const append = (event: TraceEventInput): void => {
    events.push(
      traceEventSchema.parse({
        ...event,
        version: 1,
        runId: fixtureUuid,
        sequence: events.length + 1,
        durationMs: 0,
        policyRevision: coordinatorPolicyRevision,
      }),
    );
  };
  for (const step of fixture.expected) {
    switch (step.step) {
      case 'enter':
        append({ stage: step.stage, event: 'enter' });
        break;
      case 'provider': {
        const prompt = getPrompt(`coordinator.${step.role}`);
        calls += 1;
        append(
          traceEventInputSchema.parse({
            event: 'provider-request',
            stage: step.stage,
            role: step.role,
            call: calls,
            promptId: prompt.id,
            promptRevision: prompt.revision,
            promptSha256: prompt.sha256,
            outputSchemaVersion: prompt.outputSchemaVersion,
            schemaSha256: roleSchemaFingerprint(step.role),
          }),
        );
        append({
          event: 'provider-result',
          stage: step.stage,
          role: step.role,
          call: calls,
          outcome: step.reject ? 'rejected' : 'accepted',
        });
        if (!step.reject)
          outputBytes += Buffer.byteLength(
            JSON.stringify(response(fixture, step.role)) ?? '',
            'utf8',
          );
        break;
      }
      case 'approval': {
        const action = step.stage === 'plan-approval' ? 'approve-plan' : 'approve-merge';
        append({ event: 'host-request', stage: step.stage, action });
        append({
          event: 'host-result',
          stage: step.stage,
          action,
          outcome: step.denied ? 'denied' : 'approved',
        });
        break;
      }
      case 'validation':
        append({ event: 'host-request', stage: 'validate', action: 'validate-proposal' });
        append({
          event: 'host-result',
          stage: 'validate',
          action: 'validate-proposal',
          outcome: step.failed ? 'fail' : 'pass',
        });
        break;
      case 'policy':
        append({
          event: 'policy',
          stage: step.stage,
          check: step.check,
          outcome: step.deny ? 'deny' : 'allow',
        });
        break;
    }
  }
  append({
    event: 'terminal',
    stage: fixture.terminal.stage,
    outcome: fixture.terminal.reason === 'completed' ? 'approved-proposal' : 'stopped',
    reason: fixture.terminal.reason,
    calls,
    outputBytes,
  });
  return events;
}

export async function runTraceFixtureStudy(
  manifest: ReturnType<typeof traceManifestSchema.parse>,
): Promise<{
  mode: 'fixture-only';
  externalModelCalls: 0;
  passed: boolean;
  results: Array<{
    id: string;
    passed: boolean;
    outcome: string;
    reason: string;
    calls: number;
    outputBytes: number | null;
  }>;
}> {
  assertReviewedTraceFixtures(fixtures);
  const results = [];
  for (const fixture of fixtures) {
    let validations = 0;
    const result = await coordinate(
      { requirements: structuredClone(requirements) },
      {
        propose: ({ role }) =>
          fixture.timeout
            ? new Promise(() => undefined)
            : Promise.resolve(structuredClone(response(fixture, role))),
      },
      {
        approve: ({ stage, digest }) =>
          Promise.resolve({ approved: !(stage === 'plan' && fixture.denyPlan), digest }),
        validate: () =>
          Promise.resolve(
            fixture.initialFailure && ++validations === 1
              ? structuredClone(failedGate)
              : { status: 'pass' },
          ),
      },
      {
        ...(fixture.timeout ? { timeoutMs: 250 } : {}),
        ...(fixture.maxCalls === undefined ? {} : { maxCalls: fixture.maxCalls }),
      },
    );
    try {
      const observed = replayFixtureTrace(
        { manifest, events: result.trace },
        { manifest, events: expectedEvents(fixture) },
      );
      const actual = result.status === 'stopped' ? result.reason : 'completed';
      results.push({
        id: fixture.id,
        passed: actual === fixture.terminal.reason && observed.reason === actual,
        ...observed,
      });
    } catch {
      results.push({
        id: fixture.id,
        passed: false,
        outcome: 'replay-rejected',
        reason: 'fixture-mismatch',
        calls: result.trace.filter((e) => e.event === 'provider-request').length,
        outputBytes: null,
      });
    }
  }
  return {
    mode: 'fixture-only',
    externalModelCalls: 0,
    passed: matchesReviewedTraceResults(results),
    results,
  };
}
