# Architecture Decision Record template

Use this template for significant design choices covered by the
[ADR contribution process](../CONTRIBUTING.md#architecture-decision-records-adrs).
Copy the Markdown below to `docs/guides/<topic>-adr.md`, replace the placeholders,
and keep the record focused on one decision. Use the package version and date
you actually checked for the last-verified note. Add sections for alternatives,
bundle/runtime impact, risks, or migration when relevant.

```markdown
# ADR: <Title>

> **Last verified:** stellar-hooks vX.Y.Z (YYYY-MM-DD)

**Issue:** <Link to the RFC issue>
**Status:** Proposed
**Date:** YYYY-MM-DD

## Context

What problem requires a decision? Describe the constraints and relevant
alternatives.

## Decision

What approach will we take, and why was it chosen over the alternatives?

## Consequences

What benefits, trade-offs, and risks follow? Note compatibility, migration,
and follow-up work where applicable.
```

Update the status through review (`Proposed`, `Accepted`, `Rejected`, or
`Superseded`). When replacing an accepted decision, keep the original ADR and
link it to the new one.
