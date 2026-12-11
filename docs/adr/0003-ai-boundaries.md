# ADR 0003: Optional evaluated AI workflow

Status: accepted for implementation.

Separate AI orchestration from deterministic release checks. Use scoped roles and an explicit
state machine, with allowlisted paths, approval and benchmark scoring. Reject autonomous healing
that changes expected business outcomes. A provider is optional; offline deterministic tests prove
the orchestration mechanism, not actual model accuracy.
