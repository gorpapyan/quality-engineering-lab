import { test as base, type Page } from '@playwright/test';

import { MarketplaceDbVerifier } from '../adapters/marketplace-db.js';
import { readConfig, requireLocalCapability, type FrameworkConfig } from '../core/config.js';
import { withTransport } from '../core/context.js';
import { releaseAfter } from '../core/resource.js';
import { diagnosticRunId } from '../core/run-id.js';
import { TenantFactory } from '../data/tenant.factory.js';
import { CatalogClient } from '../domains/catalog/catalog.client.js';
import { CatalogPage } from '../domains/catalog/catalog.page.js';
import type { Product } from '../domains/catalog/product.schema.js';
import { BuyerClient } from '../domains/orders/buyer.client.js';
import { BuyerPage } from '../domains/orders/buyer.page.js';
import { ProviderClient } from '../domains/payments/provider.client.js';
import { ControlClient } from '../domains/tenants/control.client.js';
import type { Tenant } from '../domains/tenants/tenant.schema.js';
import { CheckoutWorkflow } from '../workflows/checkout.workflow.js';
import { PaymentDeliveryWorkflow } from '../workflows/payment-delivery.workflow.js';
import { annotateBusinessAttempt, attachBusinessFailure } from './business-diagnostics.js';
import { rawContractRequester, type RawContractRequest } from './raw-contract-request.js';
import { withRoleBrowserPage } from './role-browser.js';
import { identifyTest, type TestIdentity } from './test-identity.js';

type Fixtures = {
  frameworkConfig: FrameworkConfig;
  rawContractRequest: RawContractRequest;
  testIdentity: TestIdentity;
  businessDiagnostics: void;
  controlClient: ControlClient;
  tenantFactory: TenantFactory;
  tenant: Tenant;
  product: Product;
  catalogClient: CatalogClient;
  buyerClient: BuyerClient;
  buyerBrowserPage: Page;
  buyerPage: BuyerPage;
  providerClient: ProviderClient;
  merchantBrowserPage: Page;
  catalogPage: CatalogPage;
  checkoutWorkflow: CheckoutWorkflow;
  paymentDelivery: PaymentDeliveryWorkflow;
  databaseVerifier: MarketplaceDbVerifier;
};

type WorkerFixtures = { workerRunId: string };

/** Compose test-scoped sessions, synthetic data, and independent oracles with fixture-managed teardown. */
export const test = base.extend<Fixtures, WorkerFixtures>({
  workerRunId: [diagnosticRunId, { scope: 'worker' }],
  frameworkConfig: [readConfig(process.env), { option: true }],

  testIdentity: async ({ workerRunId }, use, testInfo) => {
    await use(identifyTest(workerRunId, testInfo));
  },

  businessDiagnostics: [
    async ({ testIdentity }, use, testInfo) => {
      annotateBusinessAttempt(testInfo, testIdentity);
      try {
        await use();
      } finally {
        await attachBusinessFailure(testInfo, testIdentity);
      }
    },
    { auto: true },
  ],

  baseURL: async ({ frameworkConfig }, use) => {
    await use(frameworkConfig.baseURL);
  },

  rawContractRequest: async ({ playwright, frameworkConfig }, use) => {
    await use(rawContractRequester(playwright.request, frameworkConfig));
  },

  controlClient: async ({ playwright, frameworkConfig }, use) => {
    const capability = requireLocalCapability(frameworkConfig, 'controlToken');
    await withTransport(playwright.request, frameworkConfig, capability, (transport) =>
      use(new ControlClient(transport)),
    );
  },

  tenantFactory: async ({ controlClient }, use) => {
    const factory = new TenantFactory(controlClient);
    try {
      await use(factory);
    } finally {
      await factory.cleanup();
    }
  },

  tenant: async ({ tenantFactory }, use) => {
    await use(await tenantFactory.createTenant());
  },

  product: async ({ tenant }, use) => {
    await use(
      Object.freeze({
        id: tenant.productId,
        tenantId: tenant.tenantId,
        priceInCents: tenant.priceInCents,
      }),
    );
  },

  catalogClient: async ({ playwright, frameworkConfig, tenant }, use) => {
    await withTransport(playwright.request, frameworkConfig, tenant.merchantToken, (transport) =>
      use(new CatalogClient(transport)),
    );
  },

  buyerClient: async ({ playwright, frameworkConfig, tenant }, use) => {
    await withTransport(playwright.request, frameworkConfig, tenant.buyerToken, (transport) =>
      use(new BuyerClient(transport)),
    );
  },

  providerClient: async ({ playwright, frameworkConfig }, use) => {
    const capability = requireLocalCapability(frameworkConfig, 'providerToken');
    await withTransport(playwright.request, frameworkConfig, capability, (transport) =>
      use(new ProviderClient(transport)),
    );
  },

  checkoutWorkflow: async ({ buyerClient, providerClient }, use) => {
    await use(new CheckoutWorkflow(buyerClient, providerClient));
  },
  paymentDelivery: async ({ providerClient }, use) => {
    await use(new PaymentDeliveryWorkflow(providerClient));
  },

  databaseVerifier: async ({ frameworkConfig }, use) => {
    if (!frameworkConfig.local) throw new Error('Database verification requires local lab');
    const url = process.env.QE_VERIFY_DB_URL;
    if (!url)
      throw new Error('Use the disposable lab runner for independent database verification');
    const verifier = new MarketplaceDbVerifier(url);
    await releaseAfter(
      async () => {
        await verifier.connect();
        await use(verifier);
      },
      () => verifier.close(),
      () => new Error('Database verifier cleanup failed'),
    );
  },
  buyerBrowserPage: async ({ browser, frameworkConfig }, use) => {
    await withRoleBrowserPage(browser, frameworkConfig.baseURL, use);
  },
  merchantBrowserPage: async ({ browser, frameworkConfig }, use) => {
    await withRoleBrowserPage(browser, frameworkConfig.baseURL, use);
  },
  buyerPage: async ({ buyerBrowserPage, tenant }, use) => {
    const buyerPage = new BuyerPage(buyerBrowserPage);
    await buyerPage.open(tenant.buyerToken);
    await use(buyerPage);
  },
  catalogPage: async ({ merchantBrowserPage, tenant }, use) => {
    const catalogPage = new CatalogPage(merchantBrowserPage);
    await catalogPage.open(tenant.merchantToken, tenant.productId);
    await use(catalogPage);
  },
});

export { expect } from '@playwright/test';
