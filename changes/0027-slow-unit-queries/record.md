---
kind: bug
status: implemented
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
- 2026-12-24T15:18:59Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, at `e053e9d`, the commit of the
  tests and before the fix, `npm test` in `agent/` reported 769 passing and 19 failing, all of them tests of new or
  changed behavior: the stored attribution, migration 007, the two statements that must wait, the schema check, panel 1
  and the memory settings
- 2026-12-24T15:18:59Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, at `a7827ba`, `npm test` in
  `agent/` reported 788 tests passing with `HOME` set to an empty directory, and left no `postgres` process and no
  `harness-pg-` directory behind. `npm run check-changes` passed. `npm ci --omit=dev` on a copy of the two package files
  installed 14 packages and none of `embedded-postgres`
- 2026-12-24T15:18:59Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, ran `check-copy.mjs` on a
  throwaway Postgres 17 with 256 MB and 16 MB and made-up data of 150,000 events, 3,780 labels and 2,670,276 scenario
  rows, with `origin/master` before and `a9ca503` after: `diff -r` found the results equal, and migration 007 took 3.1
  s. Before and after, the command since 2026-12-01 took 15.1 s and 2.3 s, panel 1 1.02 s and 0.16 s with the list price
  and 1.03 s and 0.22 s with a scenario, and every other query of the dashboard at most 0.14 s after. Two times are
  above those of the plan by more than half, so that task stays open: the command since 2026-12-01, 2.3 s against 1.2 to
  1.4 s, and panel 1 with the list price, 0.16 s against 0.1 s. The data is not that of the planner. A first set, with
  seven models in every session, gave 4.6 s for the command. `EXPLAIN ANALYZE` showed a sort of 2.1 million scenario
  rows on disk, since Postgres expects 1 row from the join with `entry`; a query with a numbered column in place of that
  join took 2.1 s against 2.3 s, and was not taken. In the same database a batch of 500 stored events took 43 ms to
  store again, and one of 500 new labels 206 ms
- 2026-12-24T15:19:00Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, not verified, and the check of the
  human: requirements 1 to 3 on a copy of the server's database, since the sandbox has none; `docker compose config` and
  the two settings in a container, since it has no Docker, where only the `sh` expansion of the `command` is tested; and
  a restore by `pg_restore` of a dump, before or after migration 007, since the tests have no `pg_dump`. One concern to
  watch in the check against a copy: Docker gives a container 64 MB of `/dev/shm` by default, which parallel hash joins
  use, and with 16 MB of `work_mem` a query might ask for more. It did not arise here, outside a container
- 2026-12-24T15:23:21Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `e5804d77fe24cde6baf3a6f52c47cb5cf778cd22` for merging as a full review. Returned `S1`, `S2`, `P1`, `P2`, `C1`, `C2`,
  `C3`, `C4` and `C5` in `.reviews/0027-slow-unit-queries/review-2026-12-24T152227Z-openai-gpt-6.3-astra.md`. All 788
  tests passed, and the 19 failures at `e053e9d` reproduced. Could not verify the real-copy results and times, the
  original synthetic timings, Compose and its settings in a container, or dump restoration.
- 2026-12-24T15:23:39Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `e5804d77fe24cde6baf3a6f52c47cb5cf778cd22` for merging as a full review. Returned `S1`, `P1`, `C1`, `C2` and `C3` in
  `.reviews/0027-slow-unit-queries/review-2026-12-24T152331Z-openai-gpt-6.2-sol.md`. The 788 tests passed, and the
  isolated regression run had 19 expected failures. Did not repeat the synthetic benchmark or verify the real-copy
  results and timings, Docker Compose, or a dump restore.
- 2026-12-24T15:24:25Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `e5804d7` into one. Returned `S1`, `S2`, `S3`, `P1`, `P2`, `C1`, `C2`, `C3`, `C4`, `C5` and `C6`. Blocking
  findings: `S1`, `S3`, `C1`, `C2`, `C5`. The merged review is
  `.reviews/0027-slow-unit-queries/merged-2026-12-24T152425Z-anthropic-claude-sonnet-5-6.md`, of the source reviews
  `review-2026-12-24T152227Z-openai-gpt-6.3-astra.md` and `review-2026-12-24T152331Z-openai-gpt-6.2-sol.md`. No source
  review was left out.
- 2026-12-24T15:25:26Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `S1`, `S2`, `S3`, `P1`,
  `P2`, `C1`, `C2`, `C3`, `C4`, `C5` and `C6` of the merged review of `e5804d7`, by the definition of the orchestrator,
  and added their tasks to `plan.md`. `S1` stays open: it needs a copy of the server's database, which the sandbox does
  not have
- 2026-12-24T15:28:31Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `S2`, `S3`, `C1`
  and `C6`: at `3b95e9f`, without the fixes, `check-copy.test.js` failed in 6 tests and `stored-attribution.test.js` in
  1: the day before the copy was taken from the newest event, the arguments took no date of the copy, there was no
  command by the launcher, `$&` and `$role` in a project name were replaced, the refused connection left `check-copy-*`
  behind, and `usage_run` differed between the fresh and the migrated database
- 2026-12-24T15:28:31Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `P1`: none, the
  finding is in a test, and the migration already kept what the test now compares
- 2026-12-24T15:28:31Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C2` and `C5`:
  none, a name and the length of lines change no behavior. The two lines of `harness-units.json` over 120 characters
  stay, since a string of JSON cannot be wrapped
- 2026-12-24T15:28:31Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, for `P2`, ran `check-copy.mjs` as
  of `6bc4378` on a throwaway Postgres 17 with 256 MB and 16 MB and made-up data of 150,000 events, 3,780 labels and
  2,670,276 scenario rows, with `origin/master` before and `6bc4378` after: `diff -r` found the results equal, and the
  migration took 3.8 s. Seconds before and after: command since 2026-12-01 17.48 and 3.13; command since the day before
  the copy 0.09 and 0.09; selectors of project 0.07 and 0.03, role 0.00 and 0.00, cost 0.07 and 0.00, unit 0.85 and
  0.08; with the list price panel 1 1.12 and 0.20, panel 2 0.92 and 0.01, panel 3 1.55 and 0.01, panel 4 0.11 and 0.05;
  with a scenario panel 1 1.13 and 0.34, panel 2 0.77 and 0.01, panel 3 1.61 and 0.02, panel 4 0.16 and 0.16. The
  command now includes the launcher. Removed from `plan.md` the task that held these times against those of the
  approach: the data of the planner was not kept, so a difference cannot be told apart from one of the data. The bounds
  of requirements 1 and 2 are those of the check against a copy
- 2026-12-24T15:28:40Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, at `6bc4378`, with every finding
  of the review but `S1` settled, `npm test` in `agent/` reported 794 tests passing with `HOME` set to an empty
  directory, and left no `postgres` process and no temporary directory of the tests behind. `S1` is open until the check
  against a copy of the server's database
- 2026-12-24T15:30:35Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `e83d33e34675e3139b51972571d7c48effe1e010` for merging as a delta review from
  `e5804d77fe24cde6baf3a6f52c47cb5cf778cd22`. Returned `S1` and `C7` in
  `.reviews/0027-slow-unit-queries/review-2026-12-24T153001Z-openai-gpt-6.3-astra.md`. All 794 tests passed and the
  seven failures at `3b95e9f` reproduced. Could not verify real-copy results and timings, the original synthetic
  timings, Compose and container settings, or dump restoration.
- 2026-12-24T15:30:51Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `e83d33e34675e3139b51972571d7c48effe1e010` for merging as a delta review from
  `e5804d77fe24cde6baf3a6f52c47cb5cf778cd22`. Returned `S1` in
  `.reviews/0027-slow-unit-queries/review-2026-12-24T153044Z-openai-gpt-6.2-sol.md`. All 794 tests passed and the
  isolated regression run reproduced seven expected failures. Did not repeat the synthetic benchmark or verify the
  real-copy results and timings, Docker Compose, or a dump restore.
- 2026-12-24T15:31:12Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `e83d33e` into one. Returned `S1` and `C7`. Blocking findings: `S1`, `C7`. The merged review is
  `.reviews/0027-slow-unit-queries/merged-2026-12-24T153112Z-anthropic-claude-sonnet-5-6.md`, of the source reviews
  `review-2026-12-24T153001Z-openai-gpt-6.3-astra.md` and `review-2026-12-24T153044Z-openai-gpt-6.2-sol.md`. No source
  review was left out.
- 2026-12-24T15:34:59Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `C7` of the merged review
  of `e83d33e` by the definition of the orchestrator, and restored in the layout table of the README that the tests do
  not access the home directory. A change of documentation alone, which needs no regression run. `S1` stays open until
  the check against a copy of the server's database
- 2026-12-24T15:35:17Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, at `204c1c3`, the final tree of
  this step, `npm test` in `agent/` reported 794 tests passing with `HOME` set to an empty directory
- 2026-12-24T15:36:04Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `9d064165c5aad3871917999a46b3c7c84fb61be2` for merging as a delta review from
  `e83d33e34675e3139b51972571d7c48effe1e010`. Verified the README correction and returned `S1` in
  `.reviews/0027-slow-unit-queries/review-2026-12-24T153558Z-openai-gpt-6.2-sol.md`. All 794 tests passed. Did not
  verify the real-copy results and timings, Docker Compose, or a dump restore.
- 2026-12-24T15:36:06Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `9d064165c5aad3871917999a46b3c7c84fb61be2` for merging as a delta review from
  `e83d33e34675e3139b51972571d7c48effe1e010`. Returned `S1` in
  `.reviews/0027-slow-unit-queries/review-2026-12-24T153545Z-openai-gpt-6.3-astra.md`. All 794 tests passed. Could not
  verify the real-copy results and timings, Compose and container settings, or dump restoration.
- 2026-12-24T15:36:25Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `9d06416` into one. Returned `S1`. Blocking findings: `S1`. The merged review is
  `.reviews/0027-slow-unit-queries/merged-2026-12-24T153625Z-anthropic-claude-sonnet-5-6.md`, of the source reviews
  `review-2026-12-24T153558Z-openai-gpt-6.2-sol.md` and `review-2026-12-24T153545Z-openai-gpt-6.3-astra.md`. No source
  review was left out.
- 2026-12-26T14:01:19Z [Claude Code, anthropic/claude-fable-5-2] at the request of the human, who reported that the run
  had stopped, ran `check-copy.mjs` for `S1` on the desktop client and not on the server, so on a machine that is faster
  than requirement 1 allows: a throwaway container of Postgres 17.11 with 256 MB and 16 MB, held to 4 processors and 3
  GB, with the server's dump of 2026-12-26, 161,667 events, 4,766 labels and 2,880,282 scenario rows, `master` at
  `6280d3b` before and `38e52af` after. `diff -r` found the 14 results equal, also after a second application of
  migration 007, which took 3.7 s the first time and 1.6 s the second, without an error. Seconds before and after:
  command since 2026-12-01 14.62 and 1.25; command since the day before the copy 8.45 and 0.25; selectors of project
  0.05 and 0.03, role 0.00 and 0.00, cost 0.06 and 0.00, unit 0.74 and 0.12; with the list price panel 1 0.84 and 0.20,
  panel 2 0.67 and 0.01, panel 3 1.28 and 0.01, panel 4 0.36 and 0.07; with a scenario panel 1 1.21 and 0.44, panel 2
  0.60 and 0.01, panel 3 1.27 and 0.01, panel 4 0.57 and 0.24. This holds requirement 3 and the migration of requirement
  8 on real data. It does not hold the times of requirements 1 and 2, which ask for the server or a machine no faster:
  the query of the command took 47 s on the server on 2026-12-24 and 14.6 s here, on somewhat more data, so the server
  is some three times slower. `S1` stays open for the human to decide. The live installation was not touched
- 2026-12-26T14:14:40Z [Claude Code, anthropic/claude-fable-5-2] at the request of the human, ran `check-copy.mjs` for
  `S1` on the server, rpi5: a throwaway container of Postgres 17 beside the live one, with 256 MB and 16 MB, a memory
  limit of 1.5 GB and Docker's 64 MB of `/dev/shm`, with the server's dump of 2026-12-26, 161,667 events, 4,766 labels
  and 2,880,282 scenario rows, `master` at `faed2f8` before and `c048143` after. The script ran on the desktop client
  through an SSH tunnel, so the work of Postgres was the server's and the start of the command the client's. `diff -r`
  found the 14 results equal, also after a second application of migration 007, which took 19.4 s the first time and 5.4
  s the second, without an error. Seconds before: command since 2026-12-01 58.75, since the day before the copy 31.67;
  selectors of project 0.18, role 0.00, cost 0.25, unit 2.42; with the list price panels 1 to 4 2.76, 2.51, 4.82 and
  1.26; with a scenario 7.70, 2.17, 4.75 and 2.79. Seconds after, in the first run after the migration: command 7.98 and
  0.79; selectors 0.07, 0.00, 0.00 and 0.37; with the list price 0.53, 0.03, 0.05 and 0.18; with a scenario 3.01, 0.03,
  0.05 and 0.78. In a second run panel 1 with a scenario took 2.16, and in three later runs, with the table of scenarios
  in the cache, 1.12 to 1.14, the command 3.52 to 3.59 and 0.60, and panel 4 with a scenario 0.63 to 0.66. So
  requirement 3 holds, requirement 1 holds in every run, and requirement 2 holds but for panel 1 with a scenario, which
  is over its 2 seconds, at 3.01 and 2.16, until the rows of the scenario are in the cache: its plan reads all 161,667
  rows of the one scenario from 59,206 blocks of the table, which is most of the table. `S1` stays open for the human to
  decide. No parallel query failed on `/dev/shm`. The copy was removed, and the live installation was not touched
- 2026-12-26T14:14:41Z [Claude Code, anthropic/claude-fable-5-2] at the request of the human, checked the memory
  settings of requirement 12 on the desktop client, in a throwaway Compose project of the stack of `c048143`: with both
  variables `docker compose config` shows the `command` with both settings, and `SHOW shared_buffers` and
  `SHOW work_mem` give 256MB and 16MB; with neither the `command` is `postgres` alone and they give 128MB and 4MB; with
  `POSTGRES_WORK_MEM` alone the `command` holds that one setting. Ticked the task in `plan.md`
- 2026-12-26T14:16:34Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec, as the human
  decided on the check against a copy on the server: requirement 2 holds its times for a query whose data is in the
  cache, and a limitation among the decisions records the 3.0 and 2.2 seconds of the table of the units with a scenario
  in its first two runs, and why. The human accepted that and did not want it fixed. With it, the times of the check on
  the server are within requirements 1 and 2, and the results equal as requirement 3 asks, so what `S1` found missing is
  recorded. The spec has 2,393 words, against 2,223. The status stays `in-progress`
- 2026-12-26T14:16:42Z [Claude Code, anthropic/claude-fable-5-2] ticked the task of the check against a copy in
  `plan.md`: it was run on the server, as the entry above this run of corrections records, and its times are within the
  bounds of requirements 1 and 2 as requirement 2 now reads
- 2026-12-26T14:19:54Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `20a2c0d4bb7ede7dbc9cad69ff9d38f826f02f86` as a delta review from `9d064165c5aad3871917999a46b3c7c84fb61be2`. Returned
  no findings. Blocking findings: none. The review is in
  `.reviews/0027-slow-unit-queries/review-2026-12-26T141930Z-openai-gpt-6.3-astra.md`. All 794 tests passed. Could not
  independently verify the dump restore, server timings, output comparisons or Docker Compose checks.
- 2026-12-26T14:23:54Z [human] set the unit to implemented, on the review at `20a2c0d4bb7ede7dbc9cad69ff9d38f826f02f86`.
  The status is `implemented`

## Amendments
