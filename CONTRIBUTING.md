# Contributing to Stellar Hooks

Thanks for your interest in contributing! Bug reports, documentation fixes, new
hooks and examples are all welcome. Please follow our
[Code of Conduct](CODE_OF_CONDUCT.md) when taking part.

## Find something to work on

- Look for issues labeled `good first issue` or `help wanted`.
- Comment on the issue before you start so a maintainer can assign it to you.
- For a new idea, open a feature request first so the approach can be discussed.
- Report security problems as described in [SECURITY.md](SECURITY.md), not in a
  public issue.

## Set up the project

1. Fork the repository, then clone your fork:

   ```bash
   git clone https://github.com/YOUR_USERNAME/stellar-hooks
   cd stellar-hooks
   npm install
   ```

2. Create a branch from `main`, for example `feat/use-my-hook` or
   `docs/fix-typo`.

## Where things live

| Path | Contents |
|---|---|
| `src/hooks/` | React hooks |
| `src/wallets/` | Wallet adapters (see the [adapter guide](CONTRIBUTING_WALLET_ADAPTERS.md)) |
| `src/types/` | Shared TypeScript types |
| `packages/` | Framework and data-layer packages |
| `docs/` | Documentation site |
| `examples/`, `templates/` | Example apps and starter templates |
| `tests/` | End-to-end, integration and visual tests |

## Architecture Decision Records (ADRs)

We use Architecture Decision Records (ADRs) to capture significant design
choices, their context, and their trade-offs before large changes land.

### When an ADR is needed

Write an ADR when a change:

- Introduces or changes package boundaries (for example, splitting or adding
  packages under `packages/`).
- Makes a breaking change to the public API or redesigns provider/hook
  architecture (see the [SemVer policy](docs/semver-policy.md)).
- Adds a cross-cutting dependency, raises minimum runtime or peer-dependency
  requirements, or changes core state/caching/tooling layers.

Routine bug fixes, isolated hooks that follow existing conventions,
documentation updates, and internal refactors with no contract changes do not
need an ADR.

### How to propose an ADR

1. Open a GitHub issue (using the feature request template) with the `rfc`
   label (see [`.github/TRIAGE.md`](.github/TRIAGE.md)) to discuss the problem
   and scope before writing implementation code.
2. Copy the [ADR template](docs/adr-template.md) into a Markdown file under
   `docs/guides/` named `<topic>-adr.md`, replacing its placeholders. For a
   completed example, see
   [`docs/guides/monorepo-split-adr.md`](docs/guides/monorepo-split-adr.md):
   - Title: `# ADR: <Title>`
   - Verification note: `> **Last verified:** stellar-hooks vX.Y.Z (YYYY-MM-DD)`
     (required by `npm run check:guide-versions`)
   - Metadata: `**Issue:**`, `**Status:**` (`Proposed`, `Accepted`, `Rejected`,
     or `Superseded`), and `**Date:** YYYY-MM-DD`
   - Sections: `## Context`, `## Decision`, and relevant sections for
     trade-offs, bundle/runtime impact, risks, and migration path.
3. Open a pull request targeting `main` that links the RFC issue
   (`Closes #...` or `Related to #...`) and passes the documentation checks:

   ```bash
   npm run check:guide-versions
   npm run check:links
   ```

### How an ADR is reviewed and finalized

- Code owners listed in [`.github/CODEOWNERS`](.github/CODEOWNERS) are
  requested for review automatically.
- Reviewers check problem framing, alternatives considered, backward
  compatibility and SemVer impact, bundle/runtime cost, and the migration path.
- Once approved and merged, set `**Status:**` to `Accepted` and link follow-up
  implementation issues.
- If a later decision reverses an accepted ADR, keep the original file and mark
  it `Superseded` with a link to the new ADR rather than deleting it.

## Check your changes

Run the checks that apply to your change:

```bash
npx vitest run             # unit tests
npx tsc --noEmit           # type check
npx eslint src --ext .ts,.tsx
npm run check:links        # when you change documentation
```

Add or update tests when you change behavior, and update the docs when you
change a public API.

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/),
with a header of at most 100 characters:

```text
feat(hooks): add useMyHook
fix(wallets): handle a rejected signature
docs: correct the quickstart example
```

## Open a pull request

- Target the `main` branch and fill in the pull request template.
- Link the issue, for example `Closes #123`.
- Keep each pull request focused on one change.

Path-based labels are added and code owners are asked for review automatically.
