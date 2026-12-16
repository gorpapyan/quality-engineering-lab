import { createHash } from 'node:crypto';
import manifest from './manifest.json' with { type: 'json' };
import { promptManifestSchema } from './manifest-schema.ts';
import type { PromptManifestEntry } from './manifest-schema.ts';
import { promptText } from './text.ts';

export type PromptId = keyof typeof promptText;

// Version labels bind an entry to the output contract used by its owning role.
// Revisions of the actual schemas must be reviewed alongside this mapping.
const outputContractVersions = {
  'coordinator.analyst': 'risk-analysis.v1',
  'coordinator.engineer': 'test-edits.v1',
  'coordinator.reviewer': 'proposal-review.v1',
  'coordinator.investigator': 'diagnosis.v1',
  'coordinator.maintainer': 'test-edits.v1',
  'executable.baseline': 'declarative-plan.v1',
  'executable.analyst': 'executable-risk.v1',
  'executable.planner': 'declarative-plan.v1',
  'executable.reviewer': 'executable-review.v1',
} as const satisfies Record<PromptId, string>;

type Prompt = Readonly<
  Omit<PromptManifestEntry, 'id' | 'evalCaseIds'> & {
    id: PromptId;
    instructions: string;
    evalCaseIds: readonly string[];
  }
>;

/** Builds a read-only lookup for the exact, finite set of shipped prompt IDs. */
export function buildPromptRegistry(
  metadata: unknown,
  texts: Readonly<Record<PromptId, string>>,
): (id: PromptId) => Prompt {
  const parsed = promptManifestSchema.length(Object.keys(promptText).length).safeParse(metadata);
  if (!parsed.success) throw new Error('invalid-prompt-manifest');

  const index = new Map<PromptId, Prompt>();
  for (const entry of parsed.data) {
    const { id, role, sha256, evalCaseIds } = entry;
    if (!isPromptId(id) || index.has(id) || id.split('.')[1] !== role) {
      throw new Error('invalid-prompt-identity');
    }
    if (entry.outputSchemaVersion !== outputContractVersions[id]) {
      throw new Error('prompt-output-contract-mismatch');
    }
    if (new Set(evalCaseIds).size !== evalCaseIds.length) {
      throw new Error('duplicate-prompt-eval-case');
    }
    const instructions = texts[id];
    if (createHash('sha256').update(instructions, 'utf8').digest('hex') !== sha256) {
      throw new Error(`prompt-digest-mismatch: ${id}`);
    }
    index.set(
      id,
      Object.freeze({ ...entry, id, instructions, evalCaseIds: Object.freeze(evalCaseIds) }),
    );
  }

  return (id) => {
    const prompt = index.get(id);
    if (!prompt) throw new Error('unknown-prompt-id');
    return prompt;
  };
}

function isPromptId(id: string): id is PromptId {
  return Object.hasOwn(promptText, id);
}

export const promptIds = Object.freeze(Object.keys(promptText).filter(isPromptId));

export const getPrompt = buildPromptRegistry(manifest, promptText);
