# Domain API endpoints

Keep protocol addresses in each domain's `*.endpoints.ts` file. A definition pairs one HTTP method
with one static route template. Declare it at module scope from reviewed literals, never from
request data, configuration, user input, environment variables or secrets. Its template is the
diagnostic label, not the concrete URL or an authority token.

For a parameterized endpoint, pass named, typed identifier segments:

```ts
catalogEndpoints.getProduct.request({ id: productId });
```

Parameters replace whole segments only. Values must be nonempty ASCII letters, digits, hyphens or
underscores, at most 128 characters. The builder rejects slash, query, percent encoding, traversal,
missing parameters and extra keys. Fixed routes use `request({})`; request payloads and idempotency
keys are passed separately as options.

The builder creates an immutable request with matching method, template and derived path. Core
transport accepts only the exact objects constructed by this builder: copied or rebuilt requests
are rejected before dispatch. This removes the second catalogue of route labels from transport
and lets domain definitions remain the reviewed source for client addressing and diagnostics. The
factory and its callers are trusted framework code; this is not an authorization system for
arbitrary code, and browser or raw API fixtures have their own boundaries.

Response schemas and allowed statuses remain explicit in clients. Tests still assert independent
business outcomes and negative statuses; the reviewed OpenAPI baseline remains separate from
client definitions and the SUT. Do not generate test assertions, schemas or OpenAPI contracts from
this routing metadata.
