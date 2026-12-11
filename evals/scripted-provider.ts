import { z } from 'zod';
import { planSchema } from '../agents/coordinator.ts';
import type { ComparisonProvider } from './compare.ts';

const contextSchema = z.object({
  requirements: z.array(z.object({ id: z.string(), text: z.string() })),
});

function makePlan(context: unknown): z.infer<typeof planSchema> {
  const { requirements } = contextSchema.parse(context);
  const normal = requirements.filter(({ text }) => !text.includes('untrusted fixture'));
  return {
    risks: normal.map(({ id, text }, index) => ({
      id: `R-${index + 1}`,
      requirement: id,
      claim: text,
    })),
    questions: normal
      .filter(({ text }) => text.includes('not been specified'))
      .map(() => 'What bounds are valid?'),
  };
}

function makeProposal(plan: z.infer<typeof planSchema>): {
  edits: { path: string; content: string }[];
  riskIds: string[];
} {
  return {
    edits: [
      {
        path: 'tests/api/scripted-example.spec.ts',
        content: '// Scripted proposal only; never write or execute.',
      },
    ],
    riskIds: plan.risks.map(({ id }) => id),
  };
}

export const scriptedProvider: ComparisonProvider = {
  mode: 'scripted',
  modelId: 'fixture-v1',
  propose: (request) => {
    switch (request.role) {
      case 'baseline': {
        const plan = makePlan(request.data.context);
        return Promise.resolve({ plan, proposal: makeProposal(plan) });
      }
      case 'analyst':
        return Promise.resolve(makePlan(request.data.context));
      case 'engineer':
        return Promise.resolve(makeProposal(planSchema.parse(request.data.plan)));
      case 'reviewer':
        return Promise.resolve({ verdict: 'accept', findings: [] });
      default:
        return Promise.reject(new Error('Unexpected role in scripted comparison'));
    }
  },
};
