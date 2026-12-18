# Contributing to stellar-hooks

Thanks for contributing! This guide covers the practical bits: local setup,
running the checks a pull request is expected to pass, and the sign-off
requirement enforced by CI.

## Development setup

```bash
git clone https://github.com/YOUR_USERNAME/stellar-hooks
cd stellar-hooks
npm install
```

The React library lives in `src/` (hooks in `src/hooks/`, utilities in
`src/utils/`, shared types in `src/types/`). Framework-agnostic building blocks
live in `packages/core`, adapter packages in `packages/query` and
`packages/swr`, and runnable demo apps in `examples/`.

## Running the checks

```bash
# Unit and component tests (vitest, jsdom)
npx vitest run

# Type check
npx tsc --noEmit

# Lint (same invocation lint-staged uses)
npx eslint src examples --ext .ts,.tsx

# Docs site / storybook (optional, when touching docs or stories)
npm run docs:dev
npm run storybook
```

Pull requests with code changes are expected to keep `npx vitest run`,
`npx tsc --noEmit`, and the lint invocation above green, and to add focused
tests for new behavior. Bugs and features are tracked in GitHub issues —
reference the issue number in your PR description.

## Changesets

This repository uses Changesets for changelog generation and releases. Add a
changeset describing your change before opening a PR:

```bash
npx changeset
```

## Developer Certificate of Origin (DCO)

This project accepts contributions under the
[Developer Certificate of Origin](https://developercertificate.org/). Every
commit in a pull request must include a `Signed-off-by: Name <email>` trailer
stating that you wrote the code and have the right to submit it:

```
Signed-off-by: Jane Doe <jane.doe@example.com>
```

A GitHub Actions workflow (`.github/workflows/dco.yml`) checks every commit in
a PR for a valid trailer and fails with remediation instructions when one is
missing.

### Signing new commits

Add `-s` (lowercase) when committing; git appends the trailer automatically
using your `user.name` / `user.email`:

```bash
git commit -s -m "feat: add batch payout example"
```

### Signing an existing commit

Add a sign-off to your most recent commit without changing its message:

```bash
git commit --amend -s --no-edit
```

### Signing every commit in an open PR

Rebase your branch onto `main`, appending sign-offs to each commit:

```bash
git fetch origin
git rebase --signoff origin/main
git push --force-with-lease
```

### Notes

- The sign-off trailer must match the author identity of the commit
  (`user.name` / `user.email` in git config) for the cleanest history.
- Merge commits created by GitHub are skipped by the check.
- If you cannot sign a commit for legal reasons, open an issue so the
  maintainers can figure out an alternative with you.

## Code of conduct

Please review the [Code of Conduct](CODE_OF_CONDUCT.md) before opening a
pull request.
