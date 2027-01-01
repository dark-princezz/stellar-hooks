# Writing hook docs for retrieval

> **Last verified:** stellar-hooks v0.2.0 (2027-01-01)

Assistants (and people) retrieve docs by heading, so every hook page uses the same headings in the same
order. Keep each section self-contained: repeat the imports and any setup in each example instead of
referring to "the example above".

| Heading | Contents |
| --- | --- |
| `# hookName` | One-sentence description. |
| `## Summary` | What it returns and when to use it. |
| `## Signature` | The TypeScript signature. |
| `## Example` | A complete, copy-pasteable snippet with its imports. Add more as `## Example: <scenario>`. |
| `## Notes` | Gotchas, units, error behaviour. |
| `## Related` | Links to neighbouring hooks. |

Hooks that depend on a contract add `## Contract interface` between Signature and Example.

Applied so far to [useVestingSchedule](../hooks/use-vesting-schedule) and
[useVestingClaim](../hooks/use-vesting-claim); existing hook pages predate this convention.
