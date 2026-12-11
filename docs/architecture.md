# Architecture

The framework targets a standalone synthetic marketplace, not the private product. The demo API implements real
SQL persistence. Tests exercise HTTP and browser behavior independently of implementation classes.
Dependency direction: tests -> fixture composition and domain modules -> core/config/transport.
The SUT never imports the framework; the framework never imports SUT internals. Infrastructure
starts/stops the application and a disposable local database. Agents are optional and isolated from
normal execution.

```mermaid
flowchart TD
  Tests --> Fixtures
  Tests --> Workflows
  Fixtures --> Domains
  Workflows --> Domains
  Domains --> Core
  Core --> HTTP[HTTP transport]
  Domains --> Browser[Browser]
  Browser --> SUT
  HTTP --> SUT
  SUT --> PostgreSQL
```

Page/component objects contain locators and interactions. Typed clients own protocol and validation.
Small factories build owned test data; fixture scope controls lifetime and cleanup. Workflows compose
domain actions but business assertions remain in tests. Do not use mutable singletons, giant base
classes or generic Playwright clones. Use an adapter or strategy only when a boundary or alternate
implementation is real. Decorate diagnostics without changing HTTP semantics. Agent transitions
are deterministic, with explicit approval gates.

## Execution boundary

Local mode starts real PostgreSQL from a dedicated temporary directory and binds the API to loopback.
For CI, a disposable service container can supply a dedicated DATABASE_URL. Do not run unsafe seed,
reset, mutation or destructive cleanup against production or arbitrary remote endpoints. Credentials
in the local demo are synthetic and never usable outside loopback. For other deployments, supply
separate configuration and a deliberately approved data-management adapter; there is no implied
permission to mutate remote systems.

## Explicit read-only staging smoke

The staging health adapter is a separate, opt-in capability: the exact HTTPS origin must match an explicitly configured allowlist. It exposes only GET /health, refuses redirects, preserves TLS verification, validates the response and cannot use local fixture/provider/database credentials. The staging project cannot be mixed with local tests. The optional smoke requires an actual authorized target; configuration tests do not establish live external availability.
