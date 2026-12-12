import { expect, test } from '@playwright/test';

import { expectedUsd } from '../support/usd-expectation.js';

test('independent USD display oracle preserves cents, precision, and thousands grouping', () => {
  expect(expectedUsd(0)).toBe('$0.00');
  expect(expectedUsd(1)).toBe('$0.01');
  expect(expectedUsd(109)).toBe('$1.09');
  expect(expectedUsd(1_500)).toBe('$15.00');
  expect(expectedUsd(135_017)).toBe('$1,350.17');
  expect(expectedUsd(2_147_483_647)).toBe('$21,474,836.47');
});

test('independent USD display oracle rejects unsafe or fractional cent inputs', () => {
  expect(() => expectedUsd(-1)).toThrow('nonnegative integer-cent');
  expect(() => expectedUsd(1.5)).toThrow('nonnegative integer-cent');
  expect(() => expectedUsd(Number.MAX_SAFE_INTEGER + 1)).toThrow('nonnegative integer-cent');
});
