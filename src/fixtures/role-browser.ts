import type { BrowserContext, BrowserContextOptions, Page } from '@playwright/test';

import { releaseAfter } from '../core/resource.js';

type RoleBrowser = {
  newContext(options: BrowserContextOptions): Promise<Pick<BrowserContext, 'newPage' | 'close'>>;
};

/** Expose one role page with empty storage in a runner-owned browser and close its context. */
export async function withRoleBrowserPage(
  browser: RoleBrowser,
  baseURL: string,
  use: (page: Page) => Promise<void>,
): Promise<void> {
  // The Playwright Test browser inherits per-test/project context options. Start with
  // empty storage even if other non-role tests use an authenticated project option.
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  await releaseAfter(
    async () => use(await context.newPage()),
    () => context.close(),
    () => new Error('Could not close the isolated role browser context'),
  );
}
