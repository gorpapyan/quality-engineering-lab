import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { readReportJson, validateMergedSummary } from './report-metrics.ts';
import { verifyInventory } from './test-inventory.ts';

const version = 1;
const project = z.enum(['api', 'contracts', 'ui', 'journeys']);
const riskId = z.string().regex(/^[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-[1-9]\d{0,3}$/);
const file = z
  .string()
  .max(180)
  .regex(/^(api|contracts|ui|journeys)\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.spec\.ts$/);
const note = z.string().trim().min(10).max(350);
const owner = z.strictObject({ project, file, minTests: z.number().int().min(1).max(100) });
const common = { id: riskId, statement: note, oracle: note };
const risk = z.discriminatedUnion('status', [
  z.strictObject({
    ...common,
    status: z.literal('automated'),
    owners: z.array(owner).min(1).max(50),
  }),
  z.strictObject({ ...common, status: z.literal('planned'), reason: note }),
]);
const defectProject = z.enum(['api', 'ui']);
const mapping = z.strictObject({
  project: defectProject.optional().default('api'),
  defect: z.string().regex(/^[a-z][a-z0-9-]{2,79}$/),
  riskId,
  file,
  grep: z
    .string()
    .max(160)
    .regex(/^[A-Za-z0-9 -]{8,}$/),
  marker: note,
});
const manifestSchema = z.strictObject({
  version: z.literal(version),
  risks: z.array(risk).min(1).max(200),
  defects: z.array(mapping).min(1).max(50),
});
const leaf = z.object({
  title: z.string().min(1).max(500),
  file,
  id: z.string().regex(/^[a-f0-9]{20}-[a-f0-9]{20}$/),
  tests: z.array(z.object({ projectName: project, expectedStatus: z.literal('passed') })).length(1),
});
const suite = z.object({
  specs: z.array(leaf).optional(),
  suites: z.array(z.unknown()).optional(),
});
const discoverySchema = z.object({ errors: z.array(z.unknown()), suites: z.array(z.unknown()) });

export type RiskManifest = z.infer<typeof manifestSchema>;
export type RiskReport = {
  version: typeof version;
  basis: 'playwright-discovery';
  counts: {
    registeredRisks: number;
    withDiscoveredOwners: number;
    uncoveredRisks: number;
    discoveredTests: number;
    mappedDefects: number;
  };
  tests: Array<{ id: string; project: z.infer<typeof project>; riskId: string; file: string }>;
  risks: Array<{
    id: string;
    status: 'discovered' | 'uncovered';
    testCount: number;
    reason?: string;
  }>;
  defects: Array<{ id: string; riskId: string; testId: string; expectedFailure: string }>;
  observed?: {
    integration?: { firstAttemptPasses: number; riskIds: string[] };
    controlledDefects?: { confirmed: number };
  };
};

function distinct(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`Duplicate ${label}`);
}

function ownerKey(projectName: string, specPath: string): string {
  return `${projectName}:${specPath}`;
}

export function parseRiskManifest(input: unknown): RiskManifest {
  const manifest = manifestSchema.parse(input);
  distinct(
    manifest.risks.map(({ id }) => id),
    'risk ID',
  );
  distinct(
    manifest.defects.map(({ defect }) => defect),
    'controlled defect ID',
  );
  distinct(
    manifest.defects.map(({ marker }) => marker),
    'controlled defect assertion marker',
  );
  for (const entry of manifest.risks) {
    if (entry.status !== 'automated') continue;
    distinct(
      entry.owners.map((item) => ownerKey(item.project, item.file)),
      `owner for ${entry.id}`,
    );
    if (entry.owners.some((item) => !item.file.startsWith(`${item.project}/`)))
      throw new Error(`Project/file mismatch for ${entry.id}`);
  }
  for (const defect of manifest.defects) {
    const row = manifest.risks.find(({ id }) => id === defect.riskId);
    if (
      row?.status !== 'automated' ||
      !defect.grep.startsWith(`${row.id} `) ||
      !defect.marker.startsWith(`${row.id} `) ||
      !row.owners.some((item) => item.project === defect.project && item.file === defect.file)
    )
      throw new Error(`Invalid controlled defect mapping for ${defect.defect}`);
  }
  return manifest;
}

export async function loadRiskManifest(
  path: URL | string = new URL('../contracts/business-risks.json', import.meta.url),
): Promise<RiskManifest> {
  const raw = await readFile(path, 'utf8');
  return parseRiskManifest(JSON.parse(raw) as unknown);
}

function collectLeaves(suites: unknown[]): Array<z.infer<typeof leaf>> {
  return suites.flatMap((raw) => {
    const node = suite.parse(raw);
    return [...(node.specs ?? []), ...collectLeaves(node.suites ?? [])];
  });
}

export function createRiskReport(rawManifest: unknown, rawDiscovery: unknown): RiskReport {
  const manifest = parseRiskManifest(rawManifest);
  const discovery = discoverySchema.parse(rawDiscovery);
  if (discovery.errors.length) throw new Error('Risk discovery reported errors');
  const leaves = collectLeaves(discovery.suites);
  if (!leaves.length) throw new Error('Risk discovery has no integration tests');
  distinct(
    leaves.map(({ id, tests }) => `${tests[0]?.projectName}/${id}`),
    'discovered test identity',
  );
  // Enforce leaf-title uniqueness within a file/project, even under distinct describe blocks.
  distinct(
    leaves.map(({ title, file, tests }) => `${tests[0]?.projectName}:${file}:${title}`),
    'leaf title in project and file',
  );

  const counts = new Map<string, number>();
  const tests: RiskReport['tests'] = [];
  for (const entry of leaves) {
    const [prefix, next] = entry.title.split(' ');
    const id = riskId.parse(prefix);
    if (riskId.safeParse(next).success) throw new Error(`Multiple leading risk IDs for ${id}`);
    if (!entry.title.slice(id.length + 1).trim()) throw new Error(`Missing title after ${id}`);
    const row = manifest.risks.find((candidate) => candidate.id === id);
    if (!row) throw new Error(`Unregistered risk ${id}`);
    if (row.status !== 'automated')
      throw new Error(`Planned risk ${id} has undisclosed test ownership`);
    const target = row.owners.find(
      (candidate) =>
        candidate.project === entry.tests[0]?.projectName && candidate.file === entry.file,
    );
    if (!target) throw new Error(`Unexpected test owner for ${id}`);
    const key = `${id}:${ownerKey(target.project, target.file)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    tests.push({ id: entry.id, project: target.project, riskId: id, file: entry.file });
  }

  const missing: string[] = [];
  const risks: RiskReport['risks'] = manifest.risks.map((row) => {
    if (row.status === 'planned')
      return { id: row.id, status: 'uncovered', testCount: 0, reason: row.reason };
    let testCount = 0;
    for (const target of row.owners) {
      const actual = counts.get(`${row.id}:${ownerKey(target.project, target.file)}`) ?? 0;
      if (actual < target.minTests)
        missing.push(`${row.id} (${target.file}: ${actual}/${target.minTests})`);
      testCount += actual;
    }
    return { id: row.id, status: 'discovered', testCount };
  });
  if (missing.length) throw new Error(`Missing required risk ownership: ${missing.join(', ')}`);

  const defects = manifest.defects.map((defect) => {
    // Mirror runner grep selection across every leaf of the registered project.
    const matched = leaves.filter(
      (entry) =>
        entry.tests[0]?.projectName === defect.project && entry.title.includes(defect.grep),
    );
    const [test] = matched;
    if (
      matched.length !== 1 ||
      !test ||
      test.file !== defect.file ||
      !test.title.startsWith(`${defect.riskId} `)
    )
      throw new Error(
        `Controlled defect ${defect.defect} must select exactly one registered ${defect.project === 'api' ? 'API' : 'UI'} test`,
      );
    return {
      id: defect.defect,
      riskId: defect.riskId,
      testId: test.id,
      expectedFailure: defect.marker,
    };
  });
  distinct(
    defects.map(({ testId }) => testId),
    'controlled defect test mapping',
  );
  return {
    version,
    basis: 'playwright-discovery',
    counts: {
      registeredRisks: risks.length,
      withDiscoveredOwners: risks.filter(({ status }) => status === 'discovered').length,
      uncoveredRisks: risks.filter(({ status }) => status === 'uncovered').length,
      discoveredTests: leaves.length,
      mappedDefects: defects.length,
    },
    tests: tests.sort((a, b) => `${a.project}/${a.id}`.localeCompare(`${b.project}/${b.id}`)),
    risks,
    defects,
  };
}

const verifiedDefectEvidence = z.array(
  z.strictObject({
    defect: mapping.shape.defect,
    confirmed: z.literal(true),
    expectedFailure: note,
  }),
);

export function appendRiskEvidence(
  report: RiskReport,
  inputs: { mergedSummary?: unknown; defectEvidence?: unknown },
): RiskReport {
  const observed: NonNullable<RiskReport['observed']> = {};
  if (inputs.mergedSummary !== undefined) {
    const run = validateMergedSummary(inputs.mergedSummary);
    const { missing, unexpected } = verifyInventory(report.tests, run.testsById);
    if (!run.gatePassed || missing.length || unexpected.length)
      throw new Error('Merged execution is not green for the exact risk discovery inventory');
    observed.integration = {
      firstAttemptPasses: run.firstAttemptPasses,
      riskIds: report.risks.filter(({ status }) => status === 'discovered').map(({ id }) => id),
    };
  }
  if (inputs.defectEvidence !== undefined) {
    const run = verifiedDefectEvidence.parse(inputs.defectEvidence);
    distinct(
      run.map(({ defect }) => defect),
      'verified controlled defect ID',
    );
    if (
      run.length !== report.defects.length ||
      report.defects.some(
        ({ id, expectedFailure }) =>
          !run.some(
            ({ defect, expectedFailure: marker }) => defect === id && marker === expectedFailure,
          ),
      )
    )
      throw new Error(
        'Controlled defect evidence is incomplete or disagrees with the registered assertion',
      );
    observed.controlledDefects = { confirmed: run.length };
  }
  return { ...report, observed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [discovery, output, ...options] = process.argv.slice(2);
  if (!discovery || !output || options.length % 2)
    throw new Error(
      'Provide discovery JSON input and risk report output followed by optional evidence flags',
    );
  const inputs: { mergedSummary?: unknown; defectEvidence?: unknown } = {};
  for (let index = 0; index < options.length; index += 2) {
    const flag = options[index];
    const path = options[index + 1];
    if (!path) throw new Error('Missing risk evidence input path');
    if (flag === '--merged-summary' && inputs.mergedSummary === undefined)
      inputs.mergedSummary = await readReportJson(path, 'Merged risk execution evidence');
    else if (flag === '--defect-evidence' && inputs.defectEvidence === undefined)
      inputs.defectEvidence = await readReportJson(path, 'Controlled risk defect evidence');
    else throw new Error('Unknown or duplicate risk evidence flag');
  }
  const manifest = await loadRiskManifest();
  const data = await readReportJson(discovery, 'Risk discovery report');
  const discovered = createRiskReport(manifest, data);
  const report = options.length ? appendRiskEvidence(discovered, inputs) : discovered;
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  const { registeredRisks, withDiscoveredOwners, uncoveredRisks, discoveredTests, mappedDefects } =
    report.counts;
  console.log(
    `Risk traceability: ${withDiscoveredOwners}/${registeredRisks} registered risks discovered, ${uncoveredRisks} planned uncovered, ${discoveredTests} integration tests, ${mappedDefects} mapped controlled defects`,
  );
  const passed = report.observed?.integration?.firstAttemptPasses;
  const confirmed = report.observed?.controlledDefects?.confirmed;
  console.log(
    `Risk evidence: integration first-attempt passes ${passed ?? 'not supplied'}; verified controlled defects ${confirmed ?? 'not supplied'}`,
  );
}
