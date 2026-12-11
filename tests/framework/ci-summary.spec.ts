import { test, expect } from '@playwright/test';
import { mergeSummaries, summarizeReport } from '../../scripts/report-metrics.ts';
import { renderCiSummary } from '../../scripts/render-ci-summary.ts';

function report(id: string, current: number) {
  return summarizeReport({
    config: { shard: { current, total: 2 } },
    stats: { duration: 10, expected: 1, unexpected: 0, skipped: 0, flaky: 0 },
    errors: [],
    suites: [
      {
        specs: [
          {
            id,
            tests: [
              {
                projectName: 'api',
                status: 'expected',
                expectedStatus: 'passed',
                results: [{ retry: 0, status: 'passed', duration: 5, errors: [] }],
              },
            ],
          },
        ],
      },
    ],
  });
}

test('publishes only aggregate counts from screened merged metadata', () => {
  const merged = mergeSummaries(
    {
      tests: [
        { id: 'id-a', project: 'api' },
        { id: 'id-b', project: 'api' },
      ],
    },
    [report('id-a', 1), report('id-b', 2)],
  );
  const summary = renderCiSummary(merged, true);
  expect(summary).toContain('Test-result gate: passed');
  expect(summary).toContain('| Required integration tests | 2 |');
  expect(summary).toContain('| First-attempt passes | 2 |');
  expect(summary).not.toContain('id-a');
});

test('does not render unreviewed content and fails malformed screened evidence', () => {
  const raw = { message: 'UNSCREENED_CONTENT' };
  const unavailable = renderCiSummary(raw, false);
  expect(unavailable).toContain('coverage is unknown');
  expect(unavailable).not.toContain(raw.message);
  expect(() => renderCiSummary(raw, true)).toThrow('Invalid reliability summary');
});
