import { readFileSync } from 'node:fs';

import { ESLint } from 'eslint';
import { z } from 'zod';

// This test-only executable owns an independent TypeScript project service. It must exit
// before the parent process continues testing actual selector provenance. No files mutate.
const sources = z
  .array(z.string().max(1_000))
  .min(1)
  .max(16)
  .parse(JSON.parse(readFileSync(0, 'utf8')));
const eslint = new ESLint();
const observations = [];
for (const source of sources) {
  const [result] = await eslint.lintText(source, { filePath: 'src/ui/common.selectors.ts' });
  if (!result || result.fatalErrorCount) throw new Error('Selector-module probe could not parse');
  observations.push(
    result.messages
      .filter((message) => message.ruleId?.startsWith('qe-page/'))
      .map(({ ruleId, messageId, severity }) => ({ ruleId, messageId, severity })),
  );
}
console.log(JSON.stringify(observations));
