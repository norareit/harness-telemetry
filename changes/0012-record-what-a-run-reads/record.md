---
kind: feature
status: implemented
timestamp: 2026-12-10T12:44:13Z
---

# 0012 Record what a run reads and how it starts

## Log

- 2026-12-10T12:45:05Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's request, made in a
  session in AgentRite, to record what each run of Claude Code and OpenCode reads and what its first call takes, for
  AgentRite's release, as decided with the human there: every file read recorded as path and size without content, each
  read counted once by an estimate of 4 characters a token, a role per run, and `harness-usage reads` as the contract
  with AgentRite's unit 0150. Made it a feature, since the work needs decisions. Read the schema, the README, the
  checklist for harness sources, a Read result of a Claude Code transcript, a subagent's metadata and an OpenCode read
  part. Wrote `spec.md`, which answers the checklist. The status is `draft`
- 2026-12-10T13:16:19Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decision, revised
  `spec.md`: runs, roles and the first call are recorded for all five harnesses, so that the harnesses can be compared,
  as Codex against OpenCode; reads stay those of the read tools of Claude Code and OpenCode; shell reads, Junie's reads
  and Antigravity's reads are non-goals; the contract gains `reads_recorded`. Checked the sandbox homes: Codex reads
  only through shell commands, and Junie's events name an opened file without its content or size. The status stays
  `draft`
- 2026-12-10T13:46:47Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions in
  AgentRite's unit 0150, revised `spec.md`: the first call and the whole run follow a harness over time and do not
  compare harnesses, which the README and the dashboard say; a main session of Codex or Antigravity that AgentRite
  starts in a role has no role, as a recorded limitation. The status stays `draft`
- 2026-12-10T21:42:12Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed `spec.md` and `record.md` at
  `03e2ff4` as a full review. Returned `F1` through `F13` in
  `.reviews/0012-record-what-a-run-reads/spec-review-2026-12-10T214047Z-openai-gpt-6.2-sol.md`. Did not independently
  check copied or live harness payloads, OpenCode 2.x read parts or conversion, the transcript volume or retention, or
  the original discussion beyond the unit records.
- 2026-12-10T23:56:04Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions on the spec
  review's findings, revised `spec.md`: all of `F1` to `F13` accepted as recommended, with `F5` counting what the read
  tool returned into the context. The spec gains the supported usage; a run starts at its first usage event and exists
  only with one; a run's first call is its first usage event, with OpenCode's messages of several steps as a limitation;
  a role fixed by the run's first message for OpenCode and a Codex run by its `thread_id`; characters in code points of
  the tool's result; a rule for a whole read; OpenCode's tool results from the 1.x `part` and 2.x `session_part` tables,
  which the source does not read today, with a call completed after a sync recorded by a later one; paths relative to
  the run's project directory, an extra home's container directory included; `doctor` against the local archive; the
  archive commands keeping the new data; a week's sample as the runs started in it, counted whole. The contract keeps
  AgentRite's approved unit 0150 unchanged: it names the harnesses as the agent stores them, which 0150 leaves open, and
  its path rule is 0150's. Checked the OpenCode tables in the desktop client's database and an AgentRite sandbox home's.
  The status stays `draft`
- 2026-12-10T23:59:39Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed `spec.md` and `record.md` at
  `6b6d119` as a delta from `03e2ff4`. Returned `F3`, `F6`, `F8`, `F10` and `F14` in
  `.reviews/0012-record-what-a-run-reads/spec-review-2026-12-10T235835Z-openai-gpt-6.2-sol.md`. Did not independently
  check copied or live harness payloads or OpenCode 2.x read parts or conversion.
- 2026-12-11T00:02:45Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions on the delta
  spec review, revised `spec.md`: `F3`, `F6`, `F8`, `F10` and `F14` accepted as recommended. An OpenCode message holds
  one step, as none of the 9,266 messages with a step's usage in the desktop client's 1.x database had more, and a
  message of several steps, which keeps the last step's tokens, is a limitation; a read of a file with a line OpenCode
  shortens can count as whole, as a limitation; for a run from an extra home a file under the container's project
  directory is the same file under `project`, with the recorded working directory where no repository root is found,
  which keeps 0150's path rule; `reads` holds the reads recorded so far, with reads a later sync picks up as a
  limitation; `doctor` checks the local store, as its checks of stored cost and unpriced events do. The status stays
  `draft`
- 2026-12-11T00:04:24Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed `spec.md` and `record.md` at
  `13e8ecc` as a delta from `6b6d119`. Returned `F3` and `F6` in
  `.reviews/0012-record-what-a-run-reads/spec-review-2026-12-11T000358Z-openai-gpt-6.2-sol.md`. Did not independently
  check the OpenCode sample count, copied or live harness payloads, or OpenCode 2.x read parts or conversion.
- 2026-12-11T00:07:14Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decision on the second
  delta spec review, revised `spec.md`: the contract states the exceptions of `F3` and `F6` where it defines
  `first_call_input_tokens` and `whole`, the one-step OpenCode message is worded as an observation and not a guarantee,
  and a decision records that AgentRite's approved unit 0150 is left as it is, since neither exception falls in what its
  report is for. The status stays `draft`
- 2026-12-11T00:08:36Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed `spec.md` and `record.md` at
  `2005ec6` as a delta from `13e8ecc`. Returned `F15` in
  `.reviews/0012-record-what-a-run-reads/spec-review-2026-12-11T000814Z-openai-gpt-6.2-sol.md`. Did not independently
  check the historic OpenCode sample, copied or live harness payloads, or OpenCode 2.x read parts or conversion.
- 2026-12-11T00:09:42Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decision on the third
  delta spec review, revised `spec.md`: the decision on AgentRite's unit 0150 states the mismatch of the two exceptions
  as an accepted limitation, not yet seen in the data the report is for, and no longer says that 0150's report excludes
  them, `F15`. The human decided that this revision gets no further spec review. The status stays `draft`
- 2026-12-11T00:10:06Z [human] approved the spec. The status is `approved`
- 2026-12-11T00:21:09Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against the tree of the
  unit's branch, after checking the shapes it relies on in this sandbox's Claude Code transcripts, its OpenCode database
  and the installed OpenCode's read tool. Where the spec leaves the reading open, the plan takes a run's project
  directory as the root of the working directory recorded at the run's start, so that a home run's paths stay relative
  after a `cd`, has the first sync after the change re-read the harnesses once for requirement 5, and lets `doctor` hold
  only the calls completed before the last sync's start. The status stays `approved`
- 2026-12-11T00:21:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-11T00:22:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, checked the shapes of the plan
  against a copy of this sandbox's Claude Code transcripts and OpenCode database (OpenCode 2.4.5): Claude Code's `text`
  result with `file` and its `agent-setting` record, OpenCode 1.x read parts (completed, error, directory, ranged,
  truncated, `state.time.end`) and 2.x `session_part` rows (completed, error, ranged, `state.content` text starting
  `Read file `, `time.completed`). No shape differs from the plan. Not seen in the data: an image or PDF part, and a 2.x
  directory part
- 2026-12-11T00:23:56Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added `agent/test/runs.test.js` to
  the plan's files and put the tests of runs and roles of all five sources there, rather than in each source's test
  file, to keep them together. Run on the test commit, its 15 tests fail
- 2026-12-11T00:34:01Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the plan in its commit
  points (`f67011c` to `f72d229`, wrapped and completed in `759ed16`). Departures from the plan, none touching the spec:
  the tests of runs and roles are in `agent/test/runs.test.js`, and those of the `reads` command and `doctor`'s check in
  `agent/test/reads-contract.test.js`, rather than in the test files of each source, `doctor.test.js` and `cli.test.js`;
  `doctor.test.js` changed only in the number of checks, 26; the check "reads recorded" sits after "antigravity
  conversations", so that the existing order test holds; the Claude Code first working directory is taken from the first
  record that has a `cwd`, parsed only until one is found; `sync` prints its read counts and `restore-archive` and
  `compact-archive` print theirs, as the plan's CLI task asks
- 2026-12-11T00:34:06Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, verified on `759ed16`: `npm test`
  in `agent/` ran 485 tests, all passing; at the test commits `cec5bc4`, `3a43a80` and `663a7a5` the new tests failed,
  the first two on a missing behavior and the last on a missing module, and every code commit passed. On copies of this
  sandbox's Claude Code transcripts and OpenCode database, with a throwaway config and data directory and `--no-ship`,
  `sync` recorded 463 events, all with a run and 458 with a role, and 164 reads (42 Claude Code, 122 OpenCode 1.x), a
  second `sync` recorded no new read, and `doctor --only "reads recorded"` passed with 164 recorded and 3 left out. Not
  verified: the SQL of migrations 003 and 004, of the view `usage_run` and of the `harness-usage reads` queries and the
  dashboard panels, as no Postgres or Grafana was available here, nor OpenCode 2.x parts or an image or PDF read against
  real data, as the copy held none; those are covered by synthetic fixtures only
- 2026-12-11T00:40:28Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `15c65cf` as a full review.
  Returned `S1` through `S7`, `P1` and `P2`, and `C1` through `C4`. Blocking findings: `S1`, `S2`, `S3`, `S4`, `S5`,
  `S6`, `S7`, `C1`, `C2`, `C3`, `C4`. The findings are in
  `.reviews/0012-record-what-a-run-reads/review-2026-12-11T003918Z-openai-gpt-6.2-sol.md`. Did not verify the deployed
  Postgres server, the Grafana UI, the historic OpenCode sample count or real image and PDF read results.
- 2026-12-11T00:42:31Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `C1`: a test
  of the Postgres workflow against a real server or an embedded one needs a new test dependency, and the project has
  none for Postgres. Added instead tests on a recording pool of the read upsert's columns, batching and key, and of the
  two queries of `harness-usage reads` and their parameters, and the review itself ran the migrations, the view and the
  command in PGlite without a failure. The totals of the view are not asserted by any committed test
- 2026-12-11T00:42:37Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S1` to `S7`, `P1`, `P2`,
  `C2`, `C3` and `C4` of the review of `15c65cf` by the definition of the orchestrator, not as a decision of the human,
  and fixed them in `38a0172`. `S1`: a read's key is the JSON of the tuple of harness, session and call. `S2`: the role
  query of OpenCode keeps only rows whose key columns are text, whose time is a safe integer and whose agent and mode
  are text. `S3`: the saved Claude Code context is discarded when its cursor's inode differs or its offset passes the
  file's size, as the line reader discards the cursor. `S4`: a Claude Code read is filed under the project its path is
  relative to, the root of the run's starting directory. `S5`: a 2.x part is skipped only when the 1.x copy of the call
  completed. `S6`: a status other than pending, running, completed and error is unrecognised. `S7`: the first weekly
  bucket starts no earlier than the range. `P1`: a test with two stores on one data directory stands for the overlapping
  syncs. `P2`: `plan.md` now says the key is set after every source's extraction, each source having a transaction of
  its own. `C2`: one-letter names renamed. `C4`: the em dashes of changed lines replaced. `C3`: the dashboard's options
  objects are split, but the descriptions and SQL are JSON strings, which cannot be wrapped, and the file's existing
  queries are of the same kind, so eight lines still exceed 120 characters. `npm test` in `agent/` ran 494 tests, all
  passing, on `38a0172`
- 2026-12-11T00:53:52Z [human] decided the proposed decline of `C1`: declined
- 2026-12-11T00:53:53Z [human] decided on `C3` that SQL and description strings in the dashboard JSON may exceed 120
  characters, as JSON strings cannot be wrapped and the file's existing queries are of the same kind. The finding is
  settled as an exception to the line length of `AGENTS.md`
- 2026-12-11T00:56:56Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `f256bab` as a delta review
  from `15c65cf`. Returned `S3`, `S5`, `P1` and `C2`. Blocking findings: `S3`, `S5`, `C2`. The findings are in
  `.reviews/0012-record-what-a-run-reads/review-2026-12-11T005623Z-openai-gpt-6.2-sol.md`. Did not verify the deployed
  PostgreSQL server or Grafana UI.
- 2026-12-11T00:58:39Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `P1`: the
  planned overlap of two syncs is a case of the same keyed upserts the serial tests exercise, and a test that runs two
  processes at once would be timing-dependent, as the review's own run shows with one process failing on a locked
  database, which the sync's single-writer design leaves as it was before this unit
- 2026-12-11T00:58:40Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S3`, `S5` and `C2` of
  the delta review of `f256bab` by the definition of the orchestrator, not as a decision of the human, and fixed them in
  `e64536c`. `S3`: the line reader tells the Claude Code source where it starts, and the saved context is reset when
  that is 0, so one decision serves the offset and the context. `S5`: a 2.x read part is left out only when the 1.x part
  of its call classifies as a read. `C2`: the remaining one-character names of the unit's code and tests were renamed.
  `npm test` in `agent/` ran 496 tests, all passing, on `e64536c`
- 2026-12-11T01:02:31Z [human] decided the proposed decline of `P1`: declined
- 2026-12-11T01:04:38Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `2b19795` as a delta review
  from `f256bab`. Returned `S5` and `C2`. Blocking findings: `S5`, `C2`. The findings are in
  `.reviews/0012-record-what-a-run-reads/review-2026-12-11T010414Z-openai-gpt-6.2-sol.md`. Did not verify the deployed
  PostgreSQL server or Grafana UI.
- 2026-12-11T01:08:50Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S5` and `C2` of the
  delta review of `2b19795` by the definition of the orchestrator, not as a decision of the human, and fixed them in
  `f2727a9`. `S5`: a 2.x read part is left out only when the 1.x copy of its call is stored by the rules of the caller,
  which for the device is being a read and for an extra home also being well formed, and the 1.x parts are read by the
  same guarded query as for extraction, so a copy that extraction drops no longer hides the 2.x one. `C2`: the remaining
  one-character names in `test/helpers.js` and `test/schema-parity.test.js` were renamed. `npm test` in `agent/` ran 497
  tests, all passing, on `f2727a9`
- 2026-12-11T01:11:02Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `205243f` as a delta review
  from `2b19795`. Returned `S5` and `P3`. Blocking findings: `S5`. The findings are in
  `.reviews/0012-record-what-a-run-reads/review-2026-12-11T011036Z-openai-gpt-6.2-sol.md`. Did not verify the deployed
  PostgreSQL server or Grafana UI.
- 2026-12-11T01:12:01Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S5` and `P3` of the
  delta review of `205243f` by the definition of the orchestrator, not as a decision of the human, and fixed them in
  `631b025`. `S5`: each read of a home is filed as the extractor files it, with the path resolved against the
  session directory and made relative, and that one filed read decides both whether it is stored by `wellFormedRead` and
  whether its 1.x copy keeps the 2.x copy out. `P3`: the lookup of a 1.x copy is a query for the parts of that one
  session and call, not a pass over all older 1.x results. `npm test` in `agent/` ran 498 tests, all passing, on
  `631b025`. No test counts the queries of the lookup, so `P3` rests on the code
- 2026-12-11T01:13:33Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `dfdf0ef` as a delta review
  from `205243f`. Returned no findings. Blocking findings: none. The findings are in
  `.reviews/0012-record-what-a-run-reads/review-2026-12-11T011315Z-openai-gpt-6.2-sol.md`. Did not verify the deployed
  PostgreSQL server or Grafana UI.
- 2026-12-11T01:13:59Z [human] set the unit to implemented, on the review at `dfdf0ef`. The status is `implemented`
