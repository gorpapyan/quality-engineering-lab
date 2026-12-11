import { expect, test } from '@playwright/test';
import { reviewCases } from '../../evals/review-cases.ts';
import {
  gradeReviewFindings,
  inspectSyntheticReviewSource,
  reviewRubricVersion,
} from '../../evals/review-score.ts';

test('versioned review benchmark preserves labels for all good and rejected cases', () => {
  expect(reviewCases.version).toBe(reviewRubricVersion);
  expect(reviewCases.cases).toHaveLength(10);
  expect(new Set(reviewCases.cases.map((item) => item.id)).size).toBe(reviewCases.cases.length);
  const scores = reviewCases.cases.map(({ id, source, expected }) => ({
    id,
    ...gradeReviewFindings(inspectSyntheticReviewSource(source), expected),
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
