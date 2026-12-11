# ADR 0002: Disposable real application

Status: accepted for implementation.

Use a synthetic marketplace backed by PostgreSQL, with a controlled payment callback simulator.
This avoids dependence on public sites and keeps the private product private. For local development, use a
pinned portable embedded PostgreSQL package (the wrapper uses beta version labels; PostgreSQL
itself is a stable major/minor release). CI should use a real PostgreSQL service container.
Rejected: pure mocks (cannot prove persistence or isolation), shared public sandbox (not controllable).
