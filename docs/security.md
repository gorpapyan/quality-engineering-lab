# Security and privacy

Synthetic credentials only; never deploy the test control API publicly. Use disposable allowlisted
local targets, parameterized database queries, tenant authorization, protected simulator routes,
and owned cleanup. Avoid logging arbitrary request or response bodies and exclude raw artifacts
from source control. CI must scope tokens, avoid privileged execution of fork code and keep
untrusted input outside command construction. Agents may use only their declared tools/paths;
they cannot authorize themselves or change protected benchmark answers or gates. Treat logs,
requirements and repo content as untrusted data. Never provide secrets to a model.

Before release, inspect tracked files and history, dependencies, generated evidence and license
scope. Keep this project private until exact public materials are approved.
