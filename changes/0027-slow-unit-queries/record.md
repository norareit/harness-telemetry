---
kind: bug
status: in-progress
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
- 2026-12-24T14:37:27Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `bd540cc10e0086ef9589e74acbcd52c525481ab2`. Returned `F1`, `F2`, `F3`, `F4` and `F5` in
  `.reviews/0027-slow-unit-queries/spec-review-2026-12-24T143705Z-openai-gpt-6.3-astra.md`. Could not independently
  verify the server data, settings, query plans, timings or the execution of the queries in Grafana.
- 2026-12-24T14:41:23Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the spec
  review at `bd540cc1`, as the human decided on its findings. F1 is recorded as a limitation: requirement 7 covers syncs
  that share no event key, and a decision says that an event two devices both ship is attributed by the row as it is
  stored in the end. F2 is fixed in requirements 2 and 3: the time range is the 7 days that end at the newest event of
  the copy. F3 is fixed in the context: up to 18 scenarios for each event. F4 is fixed in the context: the selectors of
  the project, the role and the cost do not compute the attribution. F5 is fixed in the steps to reproduce:
  `features.units` is `true`. The spec has 1,983 words, against 1,797 before. The status stays `draft`
- 2026-12-24T14:42:42Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `b9e1169c934250c5052dacffed0b6fa31aea2a22` as a delta from `bd540cc10e0086ef9589e74acbcd52c525481ab2`. Returned `F6`
  in `.reviews/0027-slow-unit-queries/spec-review-2026-12-24T144226Z-openai-gpt-6.3-astra.md`. Could not independently
  verify which events lack scenario rows or the server’s query plans and timings.
- 2026-12-24T14:43:30Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the delta
  spec review at `b9e1169c`, at the request of the human. F6 is fixed in the limitation on an event that two devices
  both ship: each row is as one of the two orders of the syncs leaves it, and only the rows together can be as neither
  leaves them. No requirement changes. The status stays `draft`
- 2026-12-24T14:46:10Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, took item 2 of "Beyond the request"
  into the requirements as R12, as the human decided: the site's configuration of the server stack can set
  `shared_buffers` and `work_mem`, with an example of 256 MB and 16 MB for the human's server of 4 GB, which runs other
  services. A decision gives the reasons for the small values. Requirement 1 now holds its times with the values of the
  example, in place of the settings the stack sets, which is the specifier's consequence of R12 and not something the
  human asked for. The human left item 3 out, and item 1 is unit 0029. The spec has 2,202 words. The status stays
  `draft`
- 2026-12-24T14:47:22Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `f61d5189de4aef956f62ede9e0a26134e75febfc` as a delta from `b9e1169c934250c5052dacffed0b6fa31aea2a22`. Returned `F7`
  in `.reviews/0027-slow-unit-queries/spec-review-2026-12-24T144702Z-openai-gpt-6.3-astra.md`. Could not independently
  verify the memory and swap usage on the server, panel concurrency, worker counts or query timings.
- 2026-12-24T14:47:53Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, the human decided that requirement 1
  holds its times with the values of the example of R12, 256 MB of `shared_buffers` and 16 MB of `work_mem`, and
  accepted the spec at 2,202 words. The spec stays as written. The status stays `draft`
- 2026-12-24T14:48:09Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the delta
  spec review at `f61d5189`, at the request of the human. F7 is fixed in R12: `work_mem` limits each sort, and a step
  that hashes may use twice as much by Postgres's default, 32 MB with the example. The values of the example do not
  change. The status stays `draft`
- 2026-12-24T14:48:32Z [human] approved the spec. The status is `approved`
- 2026-12-24T14:58:55Z [Claude Code, anthropic/claude-opus-5-6] as the planner, wrote the plan. The label of each event
  is stored in a column that triggers in Postgres keep, and a migration 007 adds it. Tried on a throwaway Postgres 17.12
  with the memory values of the example and made-up data of the size the spec gives: the results of the command and of
  every query of the dashboard were equal before and after, and the command took 1.2 to 1.4 seconds in place of 12
  to 14. The tests of SQL move from SQLite to a real Postgres, by the npm package `embedded-postgres` as a new
  development dependency. No copy of the server's database and no Docker were at hand, so the times of requirements 1
  and 2 on real data are not yet known
- 2026-12-24T15:05:22Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, began the work. The status is
  `in-progress`. `embedded-postgres`, added as the plan says, requires `pg` 8.23.1 or newer, so the lock file moves
  `pg`, which the devices run, from 8.23.0 to 8.23.1
- 2026-12-24T15:09:00Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, corrected four things in the tests
  of `e053e9d` while making them pass: two units of one time are both taken by some event of the reference set, the way
  back to the form before migration 007 also drops and remakes `usage_run`, whose `SELECT *` takes the new column in a
  fresh schema, so the comparison of the migrated form with a fresh one leaves out `usage_run` and the reference views,
  and the recording pool of `sink-units.test.js` takes a query without parameters

## Amendments
