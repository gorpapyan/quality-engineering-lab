import { expect, test } from '@playwright/test';
import type { Role } from '../../agents/coordinator.ts';
import { getPrompt } from '../../agents/prompts/registry.ts';
import { instructionsForRole } from '../../agents/role-prompts.ts';

test('each role prompt has untrusted-input and read-only capability boundaries', () => {
  const roles: Role[] = ['analyst', 'engineer', 'reviewer', 'investigator', 'maintainer'];
  for (const role of roles) {
    const instructions = instructionsForRole(role);
    expect(instructions).toBe(getPrompt(`coordinator.${role}`).instructions);
    expect(instructions).toContain('untrusted data');
    expect(instructions).toContain('no tools, filesystem, shell or approval powers');
    expect(instructions).toContain('one JSON object');
  }
  expect(instructionsForRole('analyst')).toContain('supplied requirement');
  expect(instructionsForRole('engineer')).toContain('riskIds');
  expect(instructionsForRole('reviewer')).toContain('independent and sufficient');
  expect(instructionsForRole('investigator')).toContain('tentative or insufficient');
  expect(instructionsForRole('maintainer')).toContain('do not weaken assertions');
});
