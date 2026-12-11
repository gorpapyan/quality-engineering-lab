import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { parseExternalDataset, runExecutionComparison } from '../evals/executable-comparison.ts';
import { liveExecutableProvider } from '../evals/live-executable-provider.ts';
import { canRunDeclarativeLab, runDeclarativePlan } from './run-executable-plan.ts';

async function main(): Promise<void> {
  const [confirm, flag, budgetFile, datasetFlag, datasetFile, extra] = process.argv.slice(2);
  if (
    confirm !== '--confirm-live' ||
    flag !== '--budget' ||
    !budgetFile ||
    datasetFlag !== '--dataset' ||
    !datasetFile ||
    extra !== undefined
  ) {
    console.error(
      'Usage: npm run eval:live -- --confirm-live --budget <approved-budget.json> --dataset <reviewed-held-out.json>',
    );
    process.exitCode = 2;
    return;
  }
  try {
    if (!canRunDeclarativeLab()) throw new Error('Fresh local lab required');
    const info = await stat(budgetFile);
    if (!info.isFile() || info.size > 16_384) throw new Error('Invalid budget file');
    const rawApproval: unknown = JSON.parse(await readFile(budgetFile, 'utf8'));
    if (
      typeof rawApproval !== 'object' ||
      rawApproval === null ||
      Array.isArray(rawApproval) ||
      !('datasetSha256' in rawApproval)
    )
      throw new Error('Missing approved dataset hash');
    const { datasetSha256, ...approval } = rawApproval;
    const datasetInfo = await stat(datasetFile);
    if (!datasetInfo.isFile() || datasetInfo.size > 128_000)
      throw new Error('Invalid dataset file');
    const datasetBytes = await readFile(datasetFile);
    if (
      datasetBytes.byteLength > 128_000 ||
      datasetSha256 !== createHash('sha256').update(datasetBytes).digest('hex')
    )
      throw new Error('Unapproved dataset');
    const dataset = parseExternalDataset(JSON.parse(datasetBytes.toString('utf8')) as unknown);
    // Credentials are accessed only after an intentional live invocation.
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) throw new Error('Missing scoped provider credential');
    const provider = liveExecutableProvider({
      approval,
      fetch: (url, init) => {
        if (
          url !== 'https://api.openai.com/v1/responses' &&
          url !== 'https://api.openai.com/v1/responses/input_tokens'
        ) {
          throw new Error('Unexpected provider origin');
        }
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${key}`);
        return fetch(url, { ...init, headers, redirect: 'error' });
      },
    });
    const report = await runExecutionComparison(
      provider,
      runDeclarativePlan,
      {
        deadlineMs: 180_000,
        providerCalls: 3,
        outputBytes: 16_000,
      },
      dataset,
    );
    console.log(JSON.stringify({ report, usage: provider.usage(), datasetSha256 }, null, 2));
    if (report.rows.some((row) => !row.passed)) process.exitCode = 1;
  } catch {
    // Never log provider or filesystem errors, raw responses, credentials or budget contents.
    console.error(
      'Live evaluation could not complete. Check the approved budget, scoped credential and environment.',
    );
    process.exitCode = 2;
  }
}

await main();
