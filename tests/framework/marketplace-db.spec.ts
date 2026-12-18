import { expect, test } from '@playwright/test';

import { MarketplaceDbVerifier } from '../../src/adapters/marketplace-db.js';

test('database verifier rejects alternate targets and URL options overriding owned query policy', () => {
  const origin = 'postgres://127.0.0.1:5432';
  expect(() => new MarketplaceDbVerifier(`${origin}/qe`)).not.toThrow();
  for (const invalidUrl of [
    `${origin}/other`,
    `${origin}/qe?statement_timeout=0`,
    `${origin}/qe?options=-c%20default_transaction_read_only%3Doff`,
    'postgres://example.test:5432/qe',
  ]) {
    expect(() => new MarketplaceDbVerifier(invalidUrl)).toThrow(
      'Database verification is restricted to the disposable local lab',
    );
  }
});
