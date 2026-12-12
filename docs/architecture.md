# Architecture

The framework targets a standalone synthetic marketplace, not the private product. The demo API implements real
SQL persistence. Tests exercise HTTP and browser behavior independently of implementation classes.
Dependency direction: tests -> fixture composition and domain modules -> core/config/transport.
The SUT never imports the framework; the framework never imports SUT internals. Infrastructure
starts/stops the application and a disposable local database. Agents are optional and isolated from
normal execution.

[Framework layer map and enforced dependency matrix](archify/README.md) complement this design explanation.

```mermaid
flowchart TD
  Tests --> Fixtures
  Tests --> Workflows
  Fixtures --> Domains
  Workflows --> Domains
  Domains --> Core
  Domains --> Endpoints[Domain endpoint contracts]
  Endpoints --> Core
  Core --> HTTP[HTTP transport]
  Domains --> SharedUI[Shared UI selectors]
  Domains --> Browser[Browser]
  Fixtures --> Roles[Isolated browser roles]
  Roles --> Browser
  Browser --> SUT
  HTTP --> SUT
  SUT --> PostgreSQL
```

Page/component objects contain interactions and construct locators using their own domain selector
contracts or the independent shared UI selector module. UI selectors are constants, not locators
or browser state; core transport, API clients, factories and the SUT do not depend on them.
Tests use page/component actions by default, with named selector values allowed in UI/journey
specs where a page abstraction is not warranted. Typed clients own protocol and validation;
static endpoint contracts are defined per domain and construct bounded opaque same-origin requests.
The generic transport does not depend on domain modules. Role fixtures create and dispose separate
merchant and buyer browser contexts with empty storage, while the backend state is deliberately shared.
Small factories build owned test data; fixture scope controls lifetime and cleanup. Workflows compose
domain actions but business assertions remain in tests. Do not use mutable singletons, giant base
classes or generic Playwright clones. Use an adapter or strategy only when a boundary or alternate
implementation is real. Decorate diagnostics without changing HTTP semantics. Agent transitions
are deterministic, with explicit approval gates. The independent risk register maps discovered
business tests to owned risks and selected controlled defects, then reconciles separately observed
execution evidence. It does not infer passing coverage from a title.

Independent raw API oracles use an owned, bounded local request context; their reviewed
contract assertions do not import expected results from domain clients. Business-level
steps and automatic attempt metadata supply a safe diagnostic surface. Raw signed-in
browser artifacts are not published. A scoped browser route test may simulate failed
delivery or a lost acknowledgment, but observes persisted state through the real lab's
API and read-only SQL verifier. Device and engine projects repeat selected behavior;
their compatibility evidence is separate from the base risk inventory.

The synthetic provider-delivery route is gated by the lab control configuration and provider
authentication. Its fault schedule is per order, with a cascading database foreign key.
The payment delivery workflow explicitly retries only a 503, never a generic transport error
or mutation. It uses a finite 100/200 ms schedule and reuses one immutable event. Tests inject
a logical scheduler and independently observe business state; the normal callback contract and
transactional application remain independent of test orchestration.

## Execution boundary

Local mode starts real PostgreSQL from a dedicated temporary directory and binds the API to loopback.
For CI, a disposable service container can supply a dedicated DATABASE_URL. Do not run unsafe seed,
reset, mutation or destructive cleanup against production or arbitrary remote endpoints. Credentials
in the local demo are synthetic and never usable outside loopback. For other deployments, supply
separate configuration and a deliberately approved data-management adapter; there is no implied
permission to mutate remote systems.

## Explicit read-only staging smoke

The staging health adapter is a separate, opt-in capability: the exact HTTPS origin must match an explicitly configured allowlist. It exposes only GET /health, refuses redirects, preserves TLS verification, validates the response and cannot use local fixture/provider/database credentials. The staging project cannot be mixed with local tests. The optional smoke requires an actual authorized target; configuration tests do not establish live external availability.

## Executable AI-assisted test design

The optional declarative evaluation uses the coordinator/provider boundary for proposed test designs,
not arbitrary TypeScript patches. A bounded, typed plan describes permitted marketplace operations
and assertions. Trusted code validates the plan and executes the fixed operations against a new
disposable lab. The evaluator privately chooses the known-good or controlled-defect variant;
the proposal has no capability to select a variant, target, credential or executable command.

```mermaid
flowchart LR
  A[Approved synthetic requirements] --> B[Single-pass or role-separated proposal]
  B --> C{Strict declarative plan}
  C -->|Rejected| R[Count rejected task]
  C -->|Valid| D[Trusted fixed runner]
  E[Independent task rubric] --> D
  D --> F[Fresh correct and defective labs]
  F --> G[Observed assertions and cleanup]
  G --> H[Independent score and complete denominator]
```

A fixture-provider execution demonstrates the evaluator and test sensitivity. It does not establish
that a live model produced good tests. A live comparison requires separate explicit model/budget
approval and provider access, the same task and limits per arm, and a reviewed holdout set kept
outside the model's context. The normal Playwright test suite never calls the provider.
