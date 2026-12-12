# Operations runbook

1. Check Node version and npm install. Start a clean dedicated database and API; health must be OK.
2. Run static gates, framework tests, then API and browser checks. If startup fails, preserve
   diagnostic output and do not label it a product defect.
3. For test failure, reproduce the exact test with one worker and controlled input. Inspect
   sanitized transport status/correlation identifiers and attempt metadata. Classify product behavior,
   framework error, environment error, or flaky result. Do not increase retries or weaken
   assertions to conceal a defect.
4. Check data isolation with repeated runs and two workers; compare report counts across shards.
5. Shutdown the service and database. If setup throws, release resources; clean only owned records
   or the dedicated temporary cluster. Never delete shared data.
6. Keep failure evidence private until checked for synthetic credentials and sensitive data.

## Hosted gate and recovery map

| Gate                                                  | When                                         | Failure recovery                                                                                                                                   |
| ----------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static, framework, offline agent and dependency gates | Every PR, main push, scheduled or manual run | Identify the failed command; reproduce with the lockfile and pinned runtime. No bypass.                                                            |
| Independent contract compatibility                    | PR against its base commit                   | Inspect the reviewed contract diff; require review for unsupported schema constructs.                                                              |
| Integration shards and exact inventory reconciliation | Every quality run                            | Diagnose the first failing step; inspect metadata and reproduce only the affected test. Missing shard evidence is an unresolved run, never a pass. |
| Known-good versus seeded defect detection             | Every quality run                            | Require the known-good run to pass and the defective run to fail at the specified business assertion.                                              |
| Desktop and emulated mobile browser compatibility     | Scheduled or manual run                      | Reproduce in the affected browser; distinguish install/setup errors from application behavior.                                                     |
| Read-only staging smoke                               | Explicit local opt-in, approved HTTPS target | Confirm the allowlist and authorization; never substitute a production origin.                                                                     |

Use the run URL, commit SHA and job/attempt when reporting incidents. A failed dependency or
browser installation is an infrastructure signal, not an application defect. A timeout or
unexpected test outcome warrants investigation but does not by itself identify root cause.
Retries supply evidence, not permission to merge a flaky run. Rerun a job after an independently
confirmed transient runner failure; preserve the original run and record why it was retried.
If a shard was cancelled or failed before producing a report, record coverage as unknown and
rerun the complete workflow rather than treating absent results as zero failures.

Hosted runs retain only allowlisted, metadata-only artifacts for seven days. All framework
projects disable raw traces, screenshots and video because credentials and session state can
appear even in local recordings. For interactive troubleshooting, reproduce with synthetic
loopback data and use Playwright Inspector locally (for example, `npm run test:ui -- --debug`).
Do not copy credential-bearing values from Inspector into a report.
Never upload a raw Playwright JSON, HTML report, browser trace, cookie, authorization header,
or database contents. Review even sanitized evidence before adding it to version control.

For reliability comparisons, use comparable runs at a pinned commit, browser/runtime and worker
count. Track first-attempt passes over all required test IDs, retry recovery and final failures
separately. Suite execution duration excludes some setup/teardown and is not wall-clock CI duration.
Sum of test durations is not elapsed time under parallel execution. Do not claim historical
flake rates or performance improvements from a single run; keep the exact denominator and run URL.

References: [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use),
[workflow logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs),
[workflow artifacts](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts).
