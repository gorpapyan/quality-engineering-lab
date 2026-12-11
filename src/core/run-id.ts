import { randomUUID } from 'node:crypto';

const uuidV4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const suppliedRunId = process.env.QE_RUN_ID;

/** The wrapper provides one ID to all workers; direct calls receive a process-local fallback. */
export const diagnosticRunId: string =
  suppliedRunId !== undefined && uuidV4.test(suppliedRunId) ? suppliedRunId : randomUUID();
