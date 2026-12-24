---
kind: bug
status: draft
timestamp: 2026-12-24T13:54:31Z
supersedes:
---

# Slow unit queries

## Log

- 2026-12-24T13:54:39Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who reported that Grafana had become slow and that `harness-usage units` ends in a timeout, and asked for a
  lasting fix and not a higher timeout. The cause was measured on the server on 2026-12-24 with `EXPLAIN ANALYZE`,
  reading only: the query of the command takes 47 seconds, since the label of every stored event is computed again by
  every query and every event is joined to every scenario before the units are chosen. The human asked whether the fix
  needs a migration of the data: it does, on the server alone, which requirement 8 holds. The status is `draft`
- 2026-12-24T14:04:23Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, added the backup to the spec, as the
  human decided: requirement 10 now has the README's steps for the migration begin with a new dump on the server and its
  pull to a client, and the migration name both in its header. A decision records that this is a step of the
  instructions and not a check. The status stays `draft`

## Amendments
