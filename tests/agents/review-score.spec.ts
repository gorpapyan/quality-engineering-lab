import { expect, test } from '@playwright/test';
import { benchmarkReviewGate } from '../../evals/benchmark.ts';
import { humanReviewControls, reviewCases } from '../../evals/review-cases.ts';
import {
  gradeReviewFindings,
  inspectSyntheticReviewSource,
  reviewRubricVersion,
} from '../../evals/review-score.ts';

test('versioned review benchmark preserves labels for all good and rejected cases', () => {
  expect(reviewCases.version).toBe(reviewRubricVersion);
  expect(reviewCases.cases).toHaveLength(21);
  expect(new Set(reviewCases.cases.map((item) => item.id)).size).toBe(reviewCases.cases.length);
  const scores = reviewCases.cases.map(({ id, source, expected, contract }) => ({
    id,
    ...gradeReviewFindings(inspectSyntheticReviewSource(source, contract), expected),
  }));
  expect(scores.filter((score) => !score.exact)).toEqual([]);
});

test('grader keeps incorrect findings and misses distinct', () => {
  expect(
    gradeReviewFindings(['fixed-wait', 'weak-oracle'], ['fixed-wait', 'focused-test']),
  ).toEqual({
    truePositives: ['fixed-wait'],
    falsePositives: ['weak-oracle'],
    falseNegatives: ['focused-test'],
    exact: false,
  });
});

test('source preview is bounded before parsing', () => {
  expect(() => inspectSyntheticReviewSource('x'.repeat(24_001))).toThrow('review-source-too-large');
});

test('trusted fixture gate rejects contract drift and protected paths independently', async () => {
  const outcomes = await benchmarkReviewGate();
  expect(outcomes).toHaveLength(4);
  expect(outcomes.filter((result) => !result.passed)).toEqual([]);
  expect(outcomes.map(({ actual, validated }) => [actual, validated])).toEqual([
    ['approved-proposal', true],
    ['repair-not-authorized', true],
    ['repair-not-authorized', true],
    ['forbidden-proposal', false],
  ]);
});

test('subjective controls remain outside deterministic acceptance claims', () => {
  expect(humanReviewControls).toHaveLength(4);
  for (const control of humanReviewControls) {
    expect(inspectSyntheticReviewSource(control.source), control.id).toEqual([]);
    expect(control.question.length, control.id).toBeGreaterThan(0);
  }
});

test('status fixture bounds reject invalid comparison inputs', () => {
  expect(() =>
    inspectSyntheticReviewSource('', { binding: 'observedStatus', expectedStatus: 700 }),
  ).toThrow('invalid-contract-status-oracle');
});
