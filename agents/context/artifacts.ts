import { z } from 'zod';

export const note = z.string().trim().min(1).max(500);
const riskId = z.string().regex(/^R-[1-9]\d*$/);
const requirementId = z.string().regex(/^REQ-[A-Z0-9-]+$/);

export const planSchema = z.strictObject({
  risks: z
    .array(z.strictObject({ id: riskId, requirement: requirementId, claim: note }))
    .min(1)
    .max(12),
  questions: z.array(note).max(12),
});
export const proposalSchema = z.strictObject({
  edits: z
    .array(z.strictObject({ path: z.string().max(180), content: z.string().min(1).max(24_000) }))
    .min(1)
    .max(8),
  riskIds: z.array(riskId).min(1).max(12),
});
export const investigation = z.strictObject({
  classification: z.enum(['test-defect', 'product-defect', 'environment', 'unknown']),
  evidenceIds: z.array(z.string().regex(/^E-[1-9]\d*$/)).max(12),
  confidence: z.enum(['confirmed', 'tentative', 'insufficient']),
  rationale: note,
});
export const requirementsSchema = z
  .array(z.strictObject({ id: requirementId, text: z.string().min(1).max(2500) }))
  .min(1)
  .max(12);
export const evidenceSchema = z
  .array(z.strictObject({ id: z.string().regex(/^E-[1-9]\d*$/), message: note }))
  .max(12);
export const inputs = z.strictObject({
  requirements: requirementsSchema,
  existingEvidence: evidenceSchema.max(12).optional(),
});
