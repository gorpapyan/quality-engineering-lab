# Operations runbook

1. Check Node version and npm install. Start a clean dedicated database and API; health must be OK.
2. Run static gates, framework tests, then API and browser checks. If startup fails, preserve
   diagnostic output and do not label it a product defect.
3. For test failure, reproduce the exact test with one worker and controlled input. Inspect
   sanitized HTTP status/correlation identifiers and browser trace. Classify product behavior,
   framework error, environment error, or flaky result. Do not increase retries or weaken
   assertions to conceal a defect.
4. Check data isolation with repeated runs and two workers; compare report counts across shards.
5. Shutdown the service and database. If setup throws, release resources; clean only owned records
   or the dedicated temporary cluster. Never delete shared data.
6. Keep failure evidence private until checked for synthetic credentials and sensitive data.
