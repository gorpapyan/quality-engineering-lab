# Documentation at framework boundaries

Document a caller-visible behavior or constraint when exporting reusable transport, polling,
resource-lifecycle, fixture, or data-factory code. Explain ownership, cleanup, errors,
or how to interpret a result. Avoid repeating the signature or restating the function name.
For example, the scoped resource wrapper preserves the original failure when cleanup also fails.
Its TypeScript types already describe its callbacks.

The `qe-docs/framework-boundary` ESLint rule applies only to the source-file patterns in
[`lint/framework-jsdoc.mjs`](../lint/framework-jsdoc.mjs). It checks runtime function, class,
and variable declarations exported directly, by alias, or by default, plus implemented public
methods on those classes. Private/protected methods, constructors, accessors, type declarations,
and re-exports do not need individual comments from this rule.

The rule requires an adjacent JSDoc summary with at least four words and rejects recognized
placeholders. Use `@param` only when it explains something the caller needs to know. A supplied
tag must name a distinct, explicit parameter, without a type annotation. Describe destructured
options in the summary or their TypeScript type. The rule does not verify promises about behavior
or the quality of a comment's explanation; reviewers and runtime tests own that work.

Run the scoped gate directly when changing these contracts:

```sh
npx eslint --config lint/framework-jsdoc.mjs "src/{core,data,fixtures}/**/*.ts"
```

The [lint rule tests](../tests/framework/framework-jsdoc.spec.ts) verify positive and negative
declarations. [Resource release](../tests/framework/resource.spec.ts), [transport](../tests/framework/transport.spec.ts),
[polling](../tests/framework/poll.spec.ts), [tenant factory](../tests/framework/tenant-factory.spec.ts),
and [test identity](../tests/framework/test-identity.spec.ts) tests cover selected documented
behavior independently of the documentation check.
