import { expect, test } from '@playwright/test';

import { withRoleBrowserPage } from '../../src/fixtures/role-browser.js';

test('role browser closes the context when page setup fails', async () => {
  const setupFailure = new Error('Role page did not start');
  const lifecycle: string[] = [];
  const browser = {
    newContext(options: unknown) {
      expect(options).toEqual({
        baseURL: 'http://127.0.0.1:3110',
        storageState: { cookies: [], origins: [] },
      });
      lifecycle.push('context');
      return Promise.resolve({
        newPage() {
          lifecycle.push('page setup');
          return Promise.reject(setupFailure);
        },
        close() {
          lifecycle.push('close');
          return Promise.resolve();
        },
      });
    },
  };
  await expect(
    withRoleBrowserPage(browser, 'http://127.0.0.1:3110', () => {
      lifecycle.push('use');
      return Promise.resolve();
    }),
  ).rejects.toBe(setupFailure);
  expect(lifecycle).toEqual(['context', 'page setup', 'close']);
});
