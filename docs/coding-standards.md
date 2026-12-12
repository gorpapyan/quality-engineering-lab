# Coding standards

- Use Prettier (two spaces, single quotes, semicolons and 100-column target) and EditorConfig.
- Use lower-kebab-case file names and role suffixes, camelCase functions/variables, PascalCase types
  and classes, uppercase constants only for genuine fixed values. Use business-language names.
- Strict TS, no unchecked any or unsafe casts. Prefer unknown at external boundaries and validate it
  against Zod. Public methods have explicit return types. Use type-only imports.
- Import built-ins, third-party dependencies, then internal modules. No reverse/circular architecture
  dependencies. The architecture graph resolves actual TypeScript module references, including
  configured aliases, and rejects unreviewed dynamic/CommonJS imports. ESLint checks scoped
  naming and import grouping; it only autofixes import whitespace, never order-sensitive code.
  Prefer composition and small scoped interfaces over service locators and inheritance.
- Await or return every asynchronous operation, or attach an explicit rejection handler to a
  deliberately nonblocking operation. Bare `void` is not error handling. Cancellation must not
  defeat a deadline by waiting indefinitely for an external stream.
- The compiler rejects unused variables/parameters, missing returns and unreachable code.
  Native JavaScript tooling is linted as well; dynamic evaluation and Function constructors are
  prohibited. Unused ESLint disable directives fail the lint gate.
- Page and component helpers use synchronous, read-only locator accessors or typed locator
  factories; ordinary immutable Locator fields are also valid. Avoid cached ElementHandles,
  mutable locator fields, and getters that perform browser operations or state changes.
- Give meaningful locator constructions static, non-sensitive `.describe()` labels for reports.
  Prefer semantic Playwright locators and stable accessibility/test IDs. Every role, name,
  label, text and test ID used to select an element comes from a dedicated static selector
  module. Shared UI vocabulary lives in `src/ui/common.selectors.ts`; owning domains keep
  their own selector constants. Do not add cross-domain dependencies merely for reuse or
  hide hardcoded values in local aliases. Business data and assertion expectations remain
  independent of selectors. For fixed accessible names/labels, prefer exact matches and exercise
  the actual POM locator with both valid markup and confusable suffix controls.
  Deliberate pattern or partial matching requires a reviewed reason.
- Public framework boundaries document responsibility, lifecycle, errors or side effects when
  relevant. Comments describe contracts rather than restating obvious TypeScript types.
  Documentation lint can validate structure, not the semantic truth of prose. See
  [documentation boundaries](framework-jsdoc.md) and [page-object policy](page-object-lint.md).
- No fixed sleeps, focused tests, suppressed assertion failures or conditional branches that hide
  checks; prefer locator auto-waiting, bounded polling and separate parameterized cases.
  Register response listeners before the action and correlate an exact origin, route,
  method and relevant request identity. Assert the expected UI error, not merely an alert's
  presence. Use business-level `test.step` names without dynamic data or secrets.
  Never retry mutations through generic observation polling.
- Follow the [assertion and scenario design policy](assertion-and-test-design.md): observe UI with
  native retrying matchers before extracting values; use exact assertions for completed responses
  and independent persistent outcomes. Name policy budgets and scenario inputs without turning
  meaningful status codes or effect counts into opaque global constants.
- Business specs register through the named custom test fixture. Domain API clients use the injected
  Transport and named domain endpoint contracts; only endpoint modules may declare static
  route templates. Page/component and workflow methods return observations, not business
  assertions. Runtime response contracts belong in clients; expected results
  do not come from the actual response. Negative requests assert statuses and independent state.
- Use owned data and cleanup after failure. Separate merchant and buyer browser contexts even
  within a single journey. Avoid hidden retries on mutating HTTP requests.
- Prefix business test titles with a registered risk ID. Review changes to the independent risk
  register, and keep planned uncovered risks in the denominator. Discovery is not execution.
- Sanitize diagnostic data at source; never log bearer tokens, passwords, cookies or arbitrary bodies.
  Use only allowlisted attempt/failure metadata for public reports. Independent raw HTTP oracles
  are kept separate but must still have bounded timeouts, no redirects or implicit retries and
  owned, disposed contexts. Browser route fault tests match the reviewed local operation; keep
  actual committed state verification independent of the routed response.
- Exceptions must be narrowly scoped, justified and reviewed; never weaken a gate to achieve a pass.

CI runs runtime/type compatibility and high-confidence tracked-source secret guards, non-mutating format, lint, type, architecture and framework tests before business tests. Major Node runtime/type and compiler upgrades are coordinated, not auto-merged. The source guard is a limited defense, not a complete secret-scanning solution.
