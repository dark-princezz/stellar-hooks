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
