# Isolated merchant and buyer browser roles

The `merchantBrowserPage` and `buyerBrowserPage` fixtures each create a new browser context
and their own page. They share the test runner's browser process, not its storage or cookies.
`catalogPage` signs in only on the merchant role page; `buyerPage` signs in only on the
buyer role page. When you need network waits, accessibility scans, or other native Playwright
capabilities, request the matching raw role page, not the unrelated default `page` fixture.

The contexts use the validated framework base URL. They inherit Playwright Test's configured
browser and per-project/use context options (including viewport, locale, and device emulation)
but explicitly override storage state to start with no cookies or origins. A shared
authenticated storage snapshot is not accepted for role browser fixtures. This follows
Playwright's [context inheritance](https://playwright.dev/docs/test-use-options#explicit-context-creation-and-option-inheritance)
and [multiple contexts per test](https://playwright.dev/docs/browser-contexts#multiple-contexts-in-a-single-test).

The fixture closes its context at test teardown, including when a new page cannot be set up, and
the existing local diagnostics policy is unchanged. Tests that deliberately exercise signed-in
state can opt out of raw artifacts. Do not read, print, or upload session tokens or raw storage
snapshots. The two-role journey observes synthetic storage markers only and verifies both
sessions independently, including configured viewport/locale, an actual price update and
checkout, and independent API/database outcomes.
