# Marketplace HTTP contract

`openapi.json` is the independently reviewed contract for the synthetic marketplace. Review specification changes alongside implementation and tests. Do not create the baseline by exporting the proposed implementation's current behavior.

To compare against a reviewed Git commit, run from the repository root:

```sh
git show "${BASE_SHA}:contracts/openapi.json" > "${BASE_CONTRACT_PATH}"
node --import tsx scripts/check-contract-compatibility.ts "${BASE_CONTRACT_PATH}" contracts/openapi.json
```

Use a temporary file outside the checkout for `BASE_CONTRACT_PATH`. Set `BASE_SHA` to the exact reviewed base commit, not the proposed head. If extraction fails, stop instead of treating a missing baseline as compatible.

- **Exit 0:** no breaking changes found in the supported subset.
- **Exit 1:** breaking change or unsupported feature requiring explicit review.
- **Exit 2:** malformed/unreadable contract or incorrect invocation.

The guard covers operations, declared media and statuses, body/parameter requirements, simple object/array/primitive schemas, type-compatible enums, and supported numeric/length bounds. Old request values must remain accepted; new response values must remain valid under the old schema. A new response field can therefore be incompatible with an old schema that prohibits additional properties. Additive response statuses/media and authentication changes require review. Local JSON Pointer references are resolved without network access.

This is a conservative project-specific OpenAPI 3.1 JSON guard, not a general-purpose validator or semantic API diff. For unsupported features (such as schema composition, recursion, external references, schema-valued additional properties, and custom serialization) it asks for review and exits nonzero. It ignores descriptive metadata and vendor extensions. It cannot prove live API conformance, auth behavior, application state transitions, or client assumptions beyond the declared schema; keep those checks in the API, contract, and journey suites.
