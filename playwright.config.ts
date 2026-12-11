import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.QE_BASE_URL ?? 'http://127.0.0.1:3100';
const testWorkers = Number(process.env.QE_WORKERS ?? '2');
const chromiumExecutable = process.env.QE_CHROMIUM_EXECUTABLE;
const retainLocalDiagnostics =
  process.env.QE_LOCAL_DIAGNOSTICS === '1' &&
  !process.env.CI &&
  !process.env.QE_STAGING_MODE &&
  !process.env.QE_EVAL_MODE &&
  URL.canParse(baseURL) &&
  ['127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: true,
  failOnFlakyTests: true,
  retries: process.env.CI ? 1 : 0,
  workers: testWorkers,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: 'test-results',
  reporter:
    process.env.QE_BLOB === '1'
      ? [['blob'], ['list']]
      : [
          ['list'],
          ['json', { outputFile: 'test-results/results.json' }],
          ['html', { open: 'never' }],
        ],
  use: {
    baseURL,
    trace: retainLocalDiagnostics ? 'retain-on-failure' : 'off',
    screenshot: retainLocalDiagnostics ? 'only-on-failure' : 'off',
  },
  projects: [
    ...(process.env.QE_STAGING_MODE === 'read-only'
      ? [{ name: 'staging', testMatch: 'staging/**/*.spec.ts' }]
      : []),
    ...(process.env.QE_EVAL_MODE === 'declarative'
      ? [{ name: 'evaluation', testMatch: 'evaluation/**/*.spec.ts' }]
      : []),
    { name: 'framework', testMatch: 'framework/**/*.spec.ts' },
    { name: 'agents', testMatch: 'agents/**/*.spec.ts' },
    { name: 'api', testMatch: 'api/**/*.spec.ts' },
    { name: 'contracts', testMatch: 'contracts/**/*.spec.ts' },
    {
      name: 'ui',
      testMatch: 'ui/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumExecutable ? { launchOptions: { executablePath: chromiumExecutable } } : {}),
      },
    },
    {
      name: 'journeys',
      testMatch: 'journeys/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumExecutable ? { launchOptions: { executablePath: chromiumExecutable } } : {}),
      },
    },
    ...(process.env.QE_CROSS_BROWSER === '1'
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
        ]
      : []),
  ],
});
