---
kind: feature
status: cancelled
timestamp: 2026-12-24T14:51:00Z
supersedes:
---

# Postgres in the sandbox

## Log

- 2026-12-24T14:51:00Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who asked whether the sandbox should not have a Postgres, when told that a run of unit 0027 in the sandbox
  cannot test what Postgres alone has. That the image is Debian trixie with PostgreSQL 17 in its packages is taken from
  the kit's `SANDBOX.md` and Debian's package list, and was not tried. The status is `draft`
- 2026-12-24T14:58:08Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `d7df5d90c864e9693c3ce991dea28ae0173506cb`. Returned `F1`, `F2`, `F3`, `F4` and `F5` in
  `.reviews/0030-postgres-in-the-sandbox/spec-review-2026-12-24T145737Z-openai-gpt-6.3-astra.md`.
- 2026-12-26T14:05:54Z [human] cancelled the unit: Unit 0027 made it moot: its tests start a real Postgres 17 of their
  own, from a development dependency of the agent, in the sandbox and on a host alike, so the image of the sandbox needs
  no PostgreSQL. The human decided the cancellation on 2026-12-26. The unit `0027-slow-unit-queries` did the work or
  made it moot. The status is `cancelled`

## Amendments
