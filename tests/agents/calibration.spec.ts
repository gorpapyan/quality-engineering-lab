import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import {
  adjudicationPacket,
  calibrate,
  prepareCalibration,
  reviewerPacket,
} from '../../evals/calibration.js';

const input = {
  schemaVersion: 1,
  approvedSynthetic: true,
  content: {
    requirements: ['Keep persisted price unchanged after an invalid update.'],
    candidate: [
      'const before = await client.getPrice(productId);',
      'await editor.tryInvalidPrice(productId);',
      'expect(await client.getPrice(productId)).toEqual(before);',
    ],
  },
};

type SyntheticReview = ReturnType<typeof adjudicationPacket>['reviews'][0];

function fixture(candidate = input.content.candidate) {
  const session = prepareCalibration({ ...input, content: { ...input.content, candidate } });
  const keys = ['ownership', 'composition', 'oracle', 'lifecycle', 'style'] as const;
  const decisions: SyntheticReview['decisions'] = keys.map((dimension) => ({
    dimension,
    decision: 'rated',
    score: 2,
    evidence: [{ section: 'candidate', firstLine: 1, lastLine: 3 }],
    rationale: 'Synthetic decision used to test the calibration harness only.',
  }));
  const reviews = session.reviewers.map((reviewerId): SyntheticReview => ({
    schemaVersion: 1,
    reviewerId,
    packetSha256: session.packetSha256,
    decisions: structuredClone(decisions),
  }));
  const [first, second] = reviews;
  if (!first || !second) throw new Error('Test fixture needs a pair of reviews');
  return { session, reviews: [first, second] as const };
}

test('builds separate opaque assignments without leaking hidden metadata', () => {
  const { session } = fixture();
  const first = reviewerPacket(session, 1);
  const second = reviewerPacket(session, 2);
  expect(first.reviewerId).not.toEqual(second.reviewerId);
  expect(first.packet).toEqual(second.packet);
  expect(first.packetSha256).toEqual(second.packetSha256);
  expect(Object.keys(first).sort()).toEqual(['packet', 'packetSha256', 'reviewerId', 'rubric']);
  expect(JSON.stringify(first)).not.toContain(session.adjudicator);
  expect(JSON.stringify(first)).not.toContain(second.reviewerId);
  expect(() => prepareCalibration({ ...input, arm: 'private' })).toThrow();
  expect(() =>
    prepareCalibration({ ...input, content: { ...input.content, expectedFindings: [1] } }),
  ).toThrow();
  for (const privateLine of [
    'Experiment arm: tagged',
    'Answer key = top score',
    'const details = { "providerName": "demo", "outcome": "success" };',
    'owner@example.invalid',
    'shown ghp_' + 'A'.repeat(36),
    'escaped \u202e characters',
  ]) {
    expect(() =>
      prepareCalibration({ ...input, content: { ...input.content, candidate: [privateLine] } }),
    ).toThrow();
  }
});

test('measures independent agreements, disagreements, abstentions and denominators', () => {
  const primary = fixture();
  const [first, second] = primary.reviews;
  const replace = (
    review: typeof first,
    dimension: string,
    decision: 'not-applicable' | 'abstain' | 'rated',
  ): SyntheticReview => ({
    ...review,
    decisions: review.decisions.map((entry) => {
      if (entry.dimension !== dimension) return entry;
      const { evidence, rationale } = entry;
      const basis = { dimension: entry.dimension, evidence, rationale };
      return decision === 'rated' ? { ...basis, decision, score: 0 } : { ...basis, decision };
    }),
  });
  const changed = {
    ...primary,
    reviews: [
      replace(replace(first, 'composition', 'not-applicable'), 'style', 'not-applicable'),
      replace(
        replace(replace(second, 'oracle', 'rated'), 'lifecycle', 'abstain'),
        'style',
        'not-applicable',
      ),
    ],
  };
  const secondary = fixture([
    'const order = await api.createOrder(productId);',
    'await provider.replay(order.id);',
    'expect(await database.effectCount(order.id)).toBe(1);',
  ]);
  const { dimensions } = calibrate({ schemaVersion: 1, records: [changed, secondary] });
  expect(dimensions).toEqual([
    expect.objectContaining({
      dimension: 'ownership',
      assignedPairs: 2,
      assignedReviewerDecisions: 4,
      exactNumericAgreement: { numerator: 2, denominator: 2 },
    }),
    expect.objectContaining({
      dimension: 'composition',
      numericRatings: 3,
      notApplicable: 1,
      exactNumericAgreement: { numerator: 1, denominator: 1 },
      applicabilityDisagreements: 1,
      unresolved: 1,
    }),
    expect.objectContaining({
      dimension: 'oracle',
      exactNumericAgreement: { numerator: 1, denominator: 2 },
      numericDisagreements: 1,
    }),
    expect.objectContaining({
      dimension: 'lifecycle',
      abstentions: 1,
      exactNumericAgreement: { numerator: 1, denominator: 1 },
      unresolved: 1,
    }),
    expect.objectContaining({
      dimension: 'style',
      notApplicable: 2,
      consensusNotApplicable: 1,
      exactNumericAgreement: { numerator: 1, denominator: 1 },
    }),
  ]);
});

test('binds adjudication to exact reviews and leaves original agreement untouched', () => {
  const source = fixture();
  const [first, second] = source.reviews;
  const disagreement = {
    ...source,
    reviews: [
      first,
      { ...second, decisions: second.decisions.map((entry) => ({ ...entry, score: 1 })) },
    ],
  };
  const bound = adjudicationPacket(disagreement);
  const record = {
    ...disagreement,
    adjudication: {
      schemaVersion: 1,
      adjudicatorId: bound.adjudicatorId,
      packetSha256: bound.packetSha256,
      reviewSha256s: bound.reviewSha256s,
      decisions: [first.decisions[0]],
    },
  };
  const report = calibrate({ schemaVersion: 1, records: [record] });
  expect(report.dimensions[0]).toMatchObject({
    exactNumericAgreement: { numerator: 0, denominator: 1 },
    numericDisagreements: 1,
    adjudicated: 1,
    unresolved: 0,
  });
  expect(report.packets[0]?.rows[0]).toMatchObject({ finalScore: 2, resolution: 'adjudicated' });
  expect(
    calibrate({
      schemaVersion: 1,
      records: [{ ...record, reviews: [...record.reviews].reverse() }],
    }),
  ).toEqual(report);
  expect(() =>
    calibrate({
      schemaVersion: 1,
      records: [{ ...record, reviews: [first, second] }],
    }),
  ).toThrow('calibration-adjudication-binding');
  const consensus = adjudicationPacket(source);
  expect(() =>
    calibrate({
      schemaVersion: 1,
      records: [
        {
          ...source,
          adjudication: { ...record.adjudication, reviewSha256s: consensus.reviewSha256s },
        },
      ],
    }),
  ).toThrow('calibration-adjudication-overrides-consensus');
});

test('rejects stale packet bindings, duplicate reviewers and invalid evidence', () => {
  const source = fixture();
  const [first, second] = source.reviews;
  const changedPacket = structuredClone(source.session);
  changedPacket.packet.content.candidate[0] = 'Did not write a candidate';
  expect(() => reviewerPacket(changedPacket, 1)).toThrow('calibration-session-binding');
  expect(() => adjudicationPacket({ ...source, reviews: [first, first] })).toThrow(
    'calibration-reviewers-not-distinct',
  );
  expect(() =>
    adjudicationPacket({
      ...source,
      reviews: [first, { ...second, reviewerId: source.session.adjudicator }],
    }),
  ).toThrow('calibration-review-binding');
  expect(() =>
    adjudicationPacket({
      ...source,
      reviews: [
        first,
        {
          ...second,
          decisions: second.decisions.map((vote) => ({
            ...vote,
            evidence: [{ section: 'candidate', firstLine: 1, lastLine: 4 }],
          })),
        },
      ],
    }),
  ).toThrow('calibration-evidence-bounds');
  expect(() => calibrate({ schemaVersion: 1, records: [source, source] })).toThrow(
    'calibration-duplicate-packet',
  );
  expect(() => calibrate({ schemaVersion: 1, records: [source, fixture()] })).toThrow(
    'calibration-duplicate-content',
  );
  expect(() =>
    calibrate({ schemaVersion: 1, records: [{ ...source, reviews: [first] }] }),
  ).toThrow();
});

test('CLI emits a blinded packet and does not echo invalid input or file paths', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'qe-calibration-'));
  const path = join(directory, 'session.json');
  function invoke(args: string[]) {
    return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/calibration.ts', ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH },
      timeout: 5000,
    });
  }
  try {
    const { session } = fixture();
    await writeFile(path, JSON.stringify(session));
    const displayed = invoke(['packet', path, '1']);
    expect(displayed.status).toBe(0);
    expect(JSON.parse(displayed.stdout)).toEqual(reviewerPacket(session, 1));
    await writeFile(path, '{"forbidden":"private-value"}');
    const rejected = invoke(['packet', path, '1']);
    expect(rejected.status).toBe(1);
    expect(rejected.stdout).toBe('');
    expect(rejected.stderr.trim()).toBe('calibration-invalid-input');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
