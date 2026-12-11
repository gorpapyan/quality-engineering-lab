# Runtime locator contracts

Centralized selector constants and typed lint keep selector inputs reviewable. They cannot
prove the running application exposes the required elements. The `UI-CONTRACT-1` tests
exercise the critical merchant price editor and buyer checkout in the synthetic application.
Each required selector must match exactly one element in the relevant rendered state.
The checkout result selectors are checked after placing a real synthetic order, including the
independently expected initial total and pending state.

A separate browser test uses fixed, independently authored HTML that does not interpolate
selector constants. The same uniqueness assertion passes when one save button is present
and rejects missing and duplicate controls, verifying the exact observed counts. These controls
exercise the assertion, not an app-fault injector or a coverage claim for every locator.
Playwright's web-first count assertion is bounded; no fixed sleep, first-match fallback, or
successful test outcome is recorded for an invalid cardinality.

```sh
npm run test:ui -- --grep UI-CONTRACT-1
```
