# Page and component locator policy

This lint policy targets typed `src/**/*.page.ts` and `src/**/*.component.ts` files. It
does not lint arbitrary methods merely because they share Playwright method names, and it
does not run the page objects. Normal type checking, test execution, and review still apply.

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
  localized text or DOM structure is not what the test verifies. Raw locator strings are
  restricted to a single stable attribute contract, such as `iframe[name="checkout"]`.
  Prefer `getByTestId` to CSS that merely spells out the same test ID. If a raw selector
  outside the rule is unavoidable, document the owning dependency and limitation next to it
  and request a narrow, reviewed exception; never lower the whole gate.
- **Do not centralize every string.** Semantic literals are allowed when clear and used once.
  Keep repeated selectors in the owning page/component or a small domain-scoped map. Use a
  locale-specific label map when copy varies intentionally. Equivalent English words in
  unrelated domains do not automatically justify a shared binding.

```ts
const confirm = page
  .getByRole('button', { name: labels.confirmCheckout })
  .describe('Confirm checkout button');
```

This repository's selectors and examples target the synthetic application only.
See Playwright's [locator guide](https://playwright.dev/docs/locators),
[`Locator.describe`](https://playwright.dev/docs/api/class-locator#locator-describe) and
[handle guidance](https://playwright.dev/docs/handles).

The rules are intentionally local static checks: they do not prove selector uniqueness,
translation correctness, or complete effect freedom through runtime aliases. The regression
probes exercise actual ESLint results at both in-scope and out-of-scope paths.
