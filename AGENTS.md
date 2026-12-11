# Quality Engineering Lab

Use the synthetic SUT only. Never read/copy the private product, real credentials or unrelated repositories.
Read [architecture](docs/architecture.md), [coding standards](docs/coding-standards.md) and [test strategy](docs/test-strategy.md) before changes.
Keep work within assigned files. Preserve independent expected results, existing assertions, and quality gates; never disable checks or widen permissions to make tests pass.
Use scoped Playwright fixtures, typed clients, runtime contracts, semantic locators and bounded waits.
Use named selector values from the owning domain `.selectors.ts` or shared `src/ui/common.selectors.ts`; never inline locator selectors or bypass the lint gate. Keep assertion expectations and test data independent.
Run npm run verify and relevant integration suites; report exact results and blockers.
Do not publish additional private material, change repository visibility, send messages, or access production systems.
