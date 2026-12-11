import { AxeBuilder } from '@axe-core/playwright';

import { test, expect } from '../../src/fixtures/test.fixture.js';

test('A11Y-1 merchant product editor has no serious or critical automated violations', async ({
  merchantBrowserPage,
  catalogPage,
}) => {
  await expect(catalogPage.price).toBeVisible();
  const result = await new AxeBuilder({ page: merchantBrowserPage })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const blocking = result.violations.filter(
    (item) => item.impact === 'critical' || item.impact === 'serious',
  );
  expect(blocking.map((item) => ({ id: item.id, impact: item.impact }))).toEqual([]);
});
