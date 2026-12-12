# Page and component locator policy

Page object safety and descriptive labels are checked in typed page/component files. The
selector-value rule applies throughout framework source and UI/journey specs. It recognizes
actual typed Playwright methods, not unrelated calls that happen to use the same names.
Normal type checking, test execution, and review still apply.

- **Describe the final Locator.** Add a stable, human-readable literal describing the
  business element after composing/narrowing the locator and before returning, storing or
  using it. `.describe()` annotates the locator in reports and traces; it does not change
  selectors. Do not put test data, account values, or credentials in descriptions.
- **Keep accessors side-effect free.** A getter can return an existing `Locator` or build
  a lazy locator chain, but must not click, read the DOM, await, mutate state, call
  constructors, or hide helper work. Put work in an explicitly named action or query method.
  Keeping a lazy `readonly Locator` field is safe; caching an `ElementHandle` retains a
  particular DOM element and is disallowed in page/component fields.
- **Select by behavior.** Prefer `getByRole` with an accessible name and `getByLabel` for an
  accessible form. Use `getByTestId` for a deliberate application-test contract when
  localized text or DOM structure is not what the test verifies. Approved raw locator values are
  restricted to a single stable attribute contract, such as a named constant containing `iframe[name="checkout"]`.
  Prefer `getByTestId` to CSS that merely spells out the same test ID. If a raw selector
  outside the rule is unavoidable, document the owning dependency and limitation next to it
  and request a narrow, reviewed rule configuration exception; never lower the whole gate or suppress it inline.
- **Own every selector value.** Use a static named export from a dedicated `.selectors.ts`
  module for every role, accessible name, label, text, test ID and approved raw selector.
  Each module exports only literal string bags with `as const`. A new domain registers its
  selector module in the lint rule's allowlist once, not every new selector.
  Import values from the owning domain module. Shared roles and exact labels that span domains
  belong in [common.selectors.ts](../src/ui/common.selectors.ts); product-specific values stay in
  the [catalog](../src/domains/catalog/catalog.selectors.ts) or
  [buyer](../src/domains/orders/buyer.selectors.ts) domain. Equivalent words do not justify
  a shared contract if the business meaning differs.
- **Do not bypass selector ownership.** Inline string, template or regex values, local aliases
  and arbitrary selector helper calls are not permitted at Playwright construction sites.
  Literal object options may specify approved constants for names and text filters. Method
  extraction/binding and inline ESLint suppressions are rejected. Actual
  Locator-to-Locator composition stays allowed. Runtime or locale-dependent selector factories
  require an intentional design review and separate regression coverage before enabling them.
  Do not place test data or expected business values in the selector registry; static
  `.describe()` labels remain descriptive and independent of selection.

```ts
import { COMMON_ROLES } from '../../ui/common.selectors.js';
import { BUYER_BUTTONS } from './buyer.selectors.js';

const placeOrder = page
  .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.PLACE_ORDER, exact: true })
  .describe('Place buyer order button');
```

This repository's selectors and examples target the synthetic application only.
See Playwright's [locator guide](https://playwright.dev/docs/locators),
[`Locator.describe`](https://playwright.dev/docs/api/class-locator#locator-describe) and
[handle guidance](https://playwright.dev/docs/handles).

The rules are intentionally local static checks: they do not prove selector uniqueness,
translation correctness, or complete effect freedom through runtime aliases. The regression
probes exercise actual ESLint results at both in-scope and out-of-scope paths.
