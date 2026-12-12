import { defineConfig, devices } from '@playwright/test';

import {
  COMPATIBILITY_GLOBAL_TIMEOUT_MS,
  readPlaywrightEnvironment,
  SUITE_GLOBAL_TIMEOUT_MS,
} from './scripts/playwright-environment.ts';

const config = readPlaywrightEnvironment(process.env);
const chromiumOptions = config.chromiumExecutable
  ? { launchOptions: { executablePath: config.chromiumExecutable } }
  : {};
const criticalJourneys = ['journeys/catalog-order.spec.ts', 'journeys/role-isolation.spec.ts'];
const mobileCheckout = [
  'ui/buyer-checkout.spec.ts',
  'ui/checkout-recovery.spec.ts',
  'ui/checkout-semantics.spec.ts',
];

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: true,
  failOnFlakyTests: true,
  retries: process.env.CI ? 1 : 0,
  workers: config.workers,
  globalTimeout: config.crossBrowser ? COMPATIBILITY_GLOBAL_TIMEOUT_MS : SUITE_GLOBAL_TIMEOUT_MS,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: 'test-results',
  reporter: config.blob
    ? [['blob'], ['list']]
    : [
        ['list'],
        ['json', { outputFile: 'test-results/results.json' }],
        ['html', { open: 'never' }],
      ],
  use: {
    baseURL: config.baseURL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: config.staging
    ? [{ name: 'staging', testMatch: 'staging/**/*.spec.ts' }]
    : config.evaluation
      ? [{ name: 'evaluation', testMatch: 'evaluation/**/*.spec.ts' }]
      : [
          { name: 'framework', testMatch: 'framework/**/*.spec.ts' },
          { name: 'agents', testMatch: 'agents/**/*.spec.ts' },
          { name: 'api', testMatch: 'api/**/*.spec.ts' },
          { name: 'contracts', testMatch: 'contracts/**/*.spec.ts' },
          {
            name: 'ui',
            testMatch: 'ui/**/*.spec.ts',
            use: {
              ...devices['Desktop Chrome'],
              ...chromiumOptions,
            },
          },
          {
            name: 'journeys',
            testMatch: 'journeys/**/*.spec.ts',
            use: {
              ...devices['Desktop Chrome'],
              ...chromiumOptions,
            },
          },
          ...(config.crossBrowser
            ? [
                {
                  name: 'ui-firefox',
                  testMatch: 'ui/**/*.spec.ts',
                  use: { ...devices['Desktop Firefox'] },
                },
                {
                  name: 'ui-webkit',
                  testMatch: 'ui/**/*.spec.ts',
                  use: { ...devices['Desktop Safari'] },
                },
                {
                  name: 'journeys-firefox',
                  testMatch: criticalJourneys,
                  use: { ...devices['Desktop Firefox'] },
                },
                {
                  name: 'journeys-webkit',
                  testMatch: criticalJourneys,
                  use: { ...devices['Desktop Safari'] },
                },
                {
                  name: 'checkout-mobile-chrome',
                  testMatch: mobileCheckout,
                  use: { ...devices['Pixel 7'], ...chromiumOptions },
                },
                {
                  name: 'checkout-mobile-safari',
                  testMatch: mobileCheckout,
                  use: { ...devices['iPhone 15'] },
                },
              ]
            : []),
        ],
});
