import type { Role } from './coordinator.ts';
import { getPrompt } from './prompts/registry.ts';

/** Prompt text for a host-supplied provider; this module has no network or credential capability. */
export function instructionsForRole(role: Role): string {
  return getPrompt(`coordinator.${role}`).instructions;
}
