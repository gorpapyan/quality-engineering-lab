import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';

import { loadRiskManifest } from './risk-inventory.ts';

const { defects: cases } = await loadRiskManifest();
const result = z.object({
  status: z.string(),
  retry: z.literal(0),
  errors: z.array(z.object({ message: z.string().optional() })).default([]),
});
const reportSchema = z.object({
  stats: z.object({
    expected: z.number(),
    unexpected: z.number(),
    skipped: z.number(),
    flaky: z.number(),
  }),
  errors: z.array(z.unknown()),
  suites: z.array(z.unknown()),
});
const specSchema = z.object({
  specs: z
    .array(
      z.object({
        title: z.string(),
        file: z.string(),
        tests: z.array(z.object({ projectName: z.string(), results: z.array(result) })),
      }),
    )
    .optional(),
  suites: z.array(z.unknown()).optional(),
});
function results(
  suites: unknown[],
): Array<z.infer<typeof result> & { file: string; title: string; projectName: string }> {
  return suites.flatMap((entry) => {
    const s = specSchema.parse(entry);
    return [
      ...(s.specs ?? []).flatMap(({ file, title, tests }) =>
        tests.flatMap((test) =>
          test.results.map((attempt) => ({
            ...attempt,
            file,
            title,
            projectName: test.projectName,
          })),
        ),
      ),
      ...results(s.suites ?? []),
    ];
  });
}
await mkdir('.qe/defect-reports', { recursive: true });
await rm('.qe/defect-evidence.json', { force: true });
const evidence: { defect: string; confirmed: boolean; expectedFailure: string }[] = [];
for (const scenario of cases) {
  for (const variant of ['baseline', 'defective'] as const) {
    const reportFile = resolve('.qe/defect-reports', `${scenario.defect}-${variant}.json`);
    await rm(reportFile, { force: true });
    const env = {
      ...process.env,
      DATABASE_URL: undefined,
      QE_DISPOSABLE_DATABASE: undefined,
      QE_STAGING_MODE: undefined,
      QE_WORKERS: '1',
      PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile,
      QE_DEFECT: variant === 'defective' ? scenario.defect : '',
      QE_EXTERNAL: '0',
    };
    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/run-playwright.ts',
        `--project=${scenario.project}`,
        '--retries=0',
        '--reporter=json',
        '--grep',
        scenario.grep,
      ],
      { env, encoding: 'utf8', timeout: 120_000 },
    );
    if (run.error) throw new Error('Could not complete controlled test run');
    if (!run.stdout.includes('Independent database cleanup audit: 0 remaining test-owned rows'))
      throw new Error(`Cleanup not verified: ${scenario.defect} ${variant}`);
    const report = reportSchema.parse(JSON.parse(await readFile(reportFile, 'utf8')));
    const attempts = results(report.suites);
    if (report.errors.length || attempts.length !== 1 || report.stats.skipped || report.stats.flaky)
      throw new Error(`Unreliable evidence: ${scenario.defect} ${variant}`);
    const attempt = attempts[0];
    if (
      !attempt ||
      attempt.file !== scenario.file ||
      attempt.projectName !== scenario.project ||
      !attempt.title.startsWith(`${scenario.riskId} `) ||
      !attempt.title.includes(scenario.grep)
    )
      throw new Error(`Controlled defect selected a different spec: ${scenario.defect} ${variant}`);
    if (variant === 'baseline') {
      if (run.status !== 0 || attempt.status !== 'passed' || report.stats.expected !== 1)
        throw new Error(`Baseline did not pass: ${scenario.defect}`);
    } else {
      if (
        run.status !== 1 ||
        attempt.status !== 'failed' ||
        report.stats.unexpected !== 1 ||
        attempt.errors.length !== 1 ||
        !attempt.errors[0]?.message?.includes(scenario.marker)
      )
        throw new Error(`Incorrect failure: ${scenario.defect}`);
      evidence.push({ defect: scenario.defect, confirmed: true, expectedFailure: scenario.marker });
      console.log(`Detected ${scenario.defect} using ${scenario.marker}`);
    }
  }
}
await writeFile('.qe/defect-evidence.json', JSON.stringify(evidence, null, 2) + '\n');
console.log(`${evidence.length}/${cases.length} selected defects detected for the expected reason`);
