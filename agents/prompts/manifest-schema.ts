import { z } from 'zod';

const entrySchema = z.strictObject({
  id: z.string().max(64),
  role: z
    .string()
    .regex(/^[a-z]+$/u)
    .max(32),
  revision: z.int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  outputSchemaVersion: z
    .string()
    .regex(/^[a-z][a-z-]*\.v[1-9]\d*$/u)
    .max(64),
  evalCaseIds: z
    .array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/u))
    .min(1)
    .max(32),
});

export const promptManifestSchema = z.array(entrySchema).min(1).max(128);
export type PromptManifestEntry = z.infer<typeof entrySchema>;
