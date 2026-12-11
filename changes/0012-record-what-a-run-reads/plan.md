# 0012 Record what a run reads and how it starts

## Approach

The work comes in three layers, each built on the one before: a run and a role on every usage event, the reads of
Claude Code and OpenCode beside the usage, and what is built on both: the `doctor` check, the `harness-usage reads`
command and the dashboard.

### Runs and roles

`FIELD_ORDER` in `record.js` gains `run` and `role`, after `is_sidechain`, text or null like `agent`. They are source
fields, not derived ones, so a re-read that adds them re-ships the event and appends a line to the archive, and the
plans/004 freeze keeps the stored valuation, since `samePricingInputs` does not look at them. `wellFormed` in
`homes.js` bounds `run` as an indexed label (200 bytes) and `role` as a plain one (500 bytes).

Each source sets them on the events it yields:

* Claude Code, main transcript: `run` is the record's `sessionId`, and `role` the `agentSetting` of the first
  `agent-setting` record before the transcript's first usage event, else null
* Claude Code, `subagents/<name>.jsonl`: `run` is `<name>` without its `agent-` prefix, and `role` the `agentType` of
  the `agent-<id>.meta.json` beside it, else null
* OpenCode, 1.x and 2.x: `run` is the message's `session_id`, the child session for a subagent, and `role` the
  `agent`, else `mode`, of the session's first assistant message over both parts, by `time_created` then id
* Codex: `run` is the record's `thread_id` when it is a non-empty string, else its `session_id`, and `role` the
  subagent's `agent_role` from the first `session_meta`, else null. `source` is not a role
* Junie: `run` is the response's `agent.id` when it is a non-empty string, else null, and `role` its `agent.name`
* Antigravity: `run` is the conversation id, and `role` null

A run is identified by `(harness, session_id, run)`. A Claude Code subagent's events and reads keep the parent's
`session_id`, and an OpenCode subagent's are its child session's, so the triple is unique for every source.

The Claude Code role and the reads below need what earlier lines of a transcript said when a sync resumes inside it.
As the Codex source keeps its context, the Claude Code source keeps one per transcript, under
`watermark:claude-code:<path>` so that a backfill deletes it, as `{ inode, offset, context }` matching the cursor,
with `context` holding the role, whether a usage event has been seen, the first recorded `cwd`, and the read calls
still without a result (call id to whether it asked for a range). A resume whose stored context does not match the
cursor reads the file again from its start: every key is the harness's own id, so nothing is counted twice. The
context is stored where `readFileIncremental` stores the held cursor, so the two commit together.

Requirement 5 needs the transcripts already read to be read again once. `runSync` treats a sync as a backfill
(`full`) while the kv key `migration:0012-runs-and-reads` is absent, and sets it once the extraction of every source has
run to the end. Each source commits in a transaction of its own, so an interruption leaves the key absent and the next
sync re-reads everything, which is harmless since every key is the harness's own id. Each event read again gains a run
and a role and is recorded as `changed`: it re-ships, and the
archive gains a line for it that `compact-archive` can later fold. An event whose transcript is gone is not read and
keeps a null run.

### Reads

A read is a canonical record of its own in `record.js`: `READ_FIELD_ORDER` is `harness`, `device`, `session_id`,
`call_id`, `run`, `role`, `ts`, `project`, `path`, `whole`, `chars`, `tokens`. `makeRead` coerces it, `readKey` is
harness, session and call id, and `tokens` is `Math.ceil(chars / 4)`, with `chars` counted in code points
(`[...text].length`). The sources yield reads in the same stream as their usage events, marked `kind: "read"`, since
both come from one pass over the same lines under one cursor; `runSync` routes a read to `store.recordRead` and an
event to pricing and `store.record` as today.

**Where a read's path is relative to.** A run's project directory is `rootOf(start)`, where `start` is the working
directory recorded at the run's start and `rootOf` is `projectRootOf` when `project.detectRoot` is not false and the
identity otherwise. For Claude Code `start` is the first `cwd` of the transcript, kept in its context, and for
OpenCode the session's `directory`. The same rule holds in an extra home: the container's directory, as `/work`, has
no repository root on this device, so it stays as recorded and a file under it gets a relative path. Taking the
start rather than each record's `cwd` keeps a home run's paths relative after a `cd`: in the transcripts of
this sandbox, 496 of 1,705 records have a `cwd` below `/work`. `relativePath(base, file)`
resolves `file` against the session's directory when it is relative (OpenCode 2.x records `input.path` relative),
and returns the path from `base` when the result lies under `base`, else the absolute path. Symlinks are not
followed.

**Claude Code.** Pure functions in a new `sources/claude-code-reads.js`, shared with `doctor`:

* An `assistant` record's `tool_use` blocks named `Read` are calls; a call asks for a range when its `input` has
  `offset`, `limit` or `pages`
* A `type: "user"` record's `tool_result` blocks answer calls. The `api-request-blob` records, which repeat earlier
  results inside a request, are not results. A result is classified as:
    * `read`: `toolUseResult.type` is `text` and `toolUseResult.file` has a string `filePath`, a string `content`
      and safe-integer `numLines`, `startLine` and `totalLines`. Whole when the call asked for no range, `startLine`
      is 1 and `numLines` equals `totalLines`. `chars` from `file.content`, `ts` the record's `timestamp`, `project`
      as for usage from the record's `cwd`
    * `failed`: the block has `is_error` true. A directory is one, as Claude Code refuses it
    * `image` or `pdf`: `toolUseResult.type` is `image`, `pdf` or `parts`
    * `unrecognised`: anything else, which `doctor` names
* A call without a result yet is `pending`, and stays in the transcript's context until its result is read

**OpenCode.** Pure classification in a new `sources/opencode-reads.js`, shared with `doctor`, of the read parts:
1.x rows of `part` whose `data` has `type` `tool` and `tool` `read`, key `data.callID`, and 2.x rows of
`session_part` with `type` `tool` whose `data.name` is `read`, key the `call_id` column. A part whose `state.status`
is `error` is `failed`, one not `completed` is `pending`, and a completed one is:

* 1.x: `read` when `state.output` is a string whose header is `<path>…</path>` then `<type>file</type>`; `directory`
  for `<type>directory</type>`; `image` or `pdf` when `state.attachments` is a non-empty array or the output is
  OpenCode's "Image read successfully" or "PDF read successfully"; else `unrecognised`. `chars` from `state.output`,
  `ts` `state.time.end`, the range from `state.input.offset` and `.limit`, the path `state.input.filePath`
* 2.x: `image` or `pdf` when `state.content` holds a part of type `file`; `read` when its text parts' joined text
  starts with `Read file `; `directory` when it starts with `Read directory `; else `unrecognised`. `chars` from the
  joined text, `ts` `data.time.completed`, the range from `state.input.offset` and `.limit`, the path
  `state.input.path`

Both are whole when the input has neither `offset` nor `limit` and `state.metadata.truncated` is `false`. These are
the shapes of OpenCode 2.4.5's read tool and of the parts in this sandbox's database; the first task checks them
against the copy of real data before the tests are written on them. The header test only tells a file from what is
not one, and is not used for `whole`, as the spec's decision on OpenCode's wrapper asks. A changed format shows as
`unrecognised` in `doctor`.

The parts are read by a `time_updated` watermark per part, `watermark:opencode-reads:time_updated` and
`watermark:opencode-reads-v2:time_updated`, with `:<path>` for a home's database, re-reading the boundary with `>=` as
the messages do. A part completed after a sync has a later `time_updated` and is read by a later sync. In a home's
database the part queries keep only rows whose key columns are text and whose time is a safe integer, as
`homeMessageQuery` does, and `readHomeDatabase` returns the reads beside the events.

**Homes.** A read from a home passes `wellFormedRead` in `homes.js` before it is recorded: `session_id`, `call_id`
and `run` text of at most 200 bytes, `role` of at most 500, `path` text of at most 4,096 bytes without NUL and well
formed, `chars` a safe integer from 0 to 1e9, `whole` a boolean and `ts` within 2000 to 2100. Its `project` is the
home's. A subagent's `meta.json` is read only when `fileInHome` passes for it.

**Storage and shipping.** In the refactor that comes first, `Archive` takes a record kind (its directory, field order,
key, day and constructor) and `LocalStore.record` moves its archive decision into a private helper that takes the
`archived` table and the archive, with no change of behavior. Reads then get `reads/YYYY-MM-DD.jsonl` beside
`events/`, an `outbox_read` table and an `archived_read` table in `state.sqlite`, `recordRead`, `unsyncedReads`,
`markReadsSynced` and `hasRead`. A read has no derived field, so its line is appended when it is new or its payload
changed. `importArchive` and `compactArchive` cover both kinds, and their CLI output gives both counts.
`PostgresSink.upsertReads` upserts into `usage_read` on `(harness, session_id, call_id)`, and `runSync` ships reads
after events and scenarios.

### Postgres, the contract and the dashboard

Two migrations, each mirrored in `01-schema.sql`:

* `003-add-run-and-role.sql`: `usage_event.run` and `usage_event.role`, an index on `(harness, session_id, run)`, and
  the view `usage_run`, one row per run of the events whose `run` is not null: `harness`, `session_id`, `run`, and
  of its first event, by `ts` then `message_id`, `device`, `project`, `role` and `first_call_input_tokens` (input,
  cache read and both cache writes), then `started` (`min(ts)`), `tokens` (the sum of every counter) and `cost_usd`
* `004-add-reads.sql`: the table `usage_read`, its columns those of `READ_FIELD_ORDER` and `synced_at`, primary key
  `(harness, session_id, call_id)`, indexes on `(harness, session_id, run)` and on `ts`

`usage_run` is the one definition of a run's start, first call and totals, used by the command and the dashboard.

`harness-usage reads --since <time>` takes an ISO 8601 date (`YYYY-MM-DD`, midnight UTC) or date-time
(`YYYY-MM-DDTHH:MM[:SS[.fff]]`, with `Z` or `±HH:MM`, UTC when it has neither), checked by a round trip so that a day
that does not exist is refused. A bad time prints the reason to standard error and exits with 2. It then reads the
runs of `usage_run` with `started >= since` and their reads, and prints the document. A missing DSN or a failed
query prints the reason to standard error and exits with 1, printing nothing to standard output. The document is
built by a pure function in a new `reads-contract.js`: `version` 1, `since` and `started` as
`YYYY-MM-DDTHH:MM:SSZ`, with milliseconds only when they are not zero, runs ordered by `started`, `harness`,
`session_id` and `run`, a run's reads by `ts` and `call_id` as `{ path, whole, tokens }`, `reads_recorded` true for
`claude-code` and `opencode` only, and `reads` empty where it is false. The queries are a method of `PostgresSink`.

The dashboard gains a row at its foot: three time series per week of a run's start (`date_trunc('week', started)`)
grouped by harness and role, with the median (`percentile_cont(0.5)`) of `first_call_input_tokens`, of `tokens` and
of `cost_usd` over the runs of `usage_run` whose `started` is in the time range, and a table of the files read most,
from `usage_read` in the time range, per project and path, with the number of reads and the sum of `tokens`. All four
honour `$device` and `$harness`. Each figure panel's description says that the figures follow a harness over time
and do not compare harnesses, and why. The JSON is edited by hand, as `AGENTS.md` requires.

### `doctor`

A check "reads recorded" lists the device's own Claude Code transcripts with `listTranscripts` and its OpenCode
database with the queries the extractor uses, classifies every read call with the shared functions, and holds each
`read` against `store.hasRead`. A call is left out for a reason of requirement 2 when it is `failed`, `directory`,
`image`, `pdf` or `pending`. Only calls whose result time is before the start of the last sync's extraction are
held, since a later one cannot have been recorded yet: `runSync` stores that start as `sync:last_run_started` beside
`sync:last_run`. The check fails and names the first call, by transcript or database and call id, that is neither
recorded nor left out, an `unrecognised` one included, and gives the counts per outcome. It is absent when both
sources are disabled, and passes with a note before the first sync.

## Files

- `agent/src/record.js`: `run` and `role` in `FIELD_ORDER`; the read record (`READ_FIELD_ORDER`, `makeRead`,
  `readKey`, `readDay`, `estimateTokens`)
- `agent/src/archive.js`: an archive per record kind
- `agent/src/local-store.js`: the archive decision as a helper; `outbox_read`, `archived_read` and the read methods;
  restore and compact of both kinds
- `agent/src/homes.js`: `run` and `role` bounds in `wellFormed`; `wellFormedRead`
- `agent/src/reads-path.js` (new): `rootOf` and `relativePath`
- `agent/src/sources/claude-code.js`: run, role and reads, the per-transcript context, `meta.json`
- `agent/src/sources/claude-code-reads.js` (new): calls, results, classification and pairing
- `agent/src/sources/opencode.js`: run, role, the read parts of both parts and of homes, their watermarks
- `agent/src/sources/opencode-reads.js` (new): classification of a read part per version
- `agent/src/sources/codex.js`, `agent/src/sources/junie.js`, `agent/src/sources/antigravity.js`: run and role
- `agent/src/sync.js`: the one-time re-read, routing reads, shipping reads, `sync:last_run_started`
- `agent/src/sink-postgres.js`: `upsertReads`, `usage_read` and `usage_run` in the schema checks, the contract queries
- `agent/src/reads-contract.js` (new): parsing `--since` and building the document
- `agent/src/cli.js`: the `reads` command, read counts in `sync`, `restore-archive` and `compact-archive`, usage text
- `agent/src/doctor.js`: the "reads recorded" check
- `agent/test/helpers.js`: builders for read calls and results, OpenCode `part` and `session_part` rows, meta files
- `agent/test/record.test.js`, `agent/test/sources.test.js`, `agent/test/codex.test.js`, `agent/test/junie.test.js`,
  `agent/test/antigravity.test.js`, `agent/test/homes.test.js`, `agent/test/local-store.test.js`,
  `agent/test/schema-parity.test.js`, `agent/test/doctor.test.js`, `agent/test/cli.test.js`: the tests below
- `agent/test/runs.test.js` (new): the tests of runs and roles of all sources, the first sync's re-read, `makeEvent`
  and `wellFormed`, in one file rather than in the files of each source
- `agent/test/reads.test.js` (new): the read record, paths, both classifiers and the contract
- `server/postgres/init/01-schema.sql`: the columns, `usage_read` and `usage_run`
- `server/postgres/migrations/003-add-run-and-role.sql`, `server/postgres/migrations/004-add-reads.sql` (new)
- `server/grafana/dashboards/harness-usage.json`: the new row
- `README.md`: what requirement 9 asks

## Tasks

- [x] Hold the shapes of the Approach against a copy of real data, made in a temporary directory from the sandbox's
  `~/.claude/projects` and `~/.local/share/opencode/opencode.db`, and against OpenCode's read tool in the
  installed binary: Claude Code's `text` result and its `agent-setting` record, and OpenCode's 1.x and 2.x read
  parts, completed, failed, ranged and truncated. Where a shape differs, write it in `record.md` and stop for the
  human before going on. (R1, R2, R3)
- [x] Refactor, no change of behavior: `Archive` takes a record kind, with the event kind built from `record.js`, and
  `LocalStore.record` moves its archive decision into a private helper; the suite passes unchanged. (R4)
- [x] Write the tests of runs and roles: `makeEvent` keeps `run` and `role` and nulls an empty one; per source, the
  run and role of the table, a Claude Code main session's role kept across a resume and fixed by the first
  `agent-setting` before the first usage event, a subagent's role from `meta.json` and null without it, a home's
  `meta.json` that links outside the home ignored, an OpenCode session whose later `compaction` message keeps the
  first message's role, read from 1.x, from 2.x and from a converted database, a Codex main session with no role and
  a subagent with its `agent_role`; `wellFormed` refusing an oversized `run` or `role`; the first sync after the
  change giving the events of a transcript already read their run and role, once, while an event whose transcript is
  gone keeps none; `restore-archive` and `compact-archive` keeping both fields; the schema parity of the new columns
  and of the migration. (R3, R4, R5, R10)
- [x] Add `run` and `role` to `record.js`, the bounds to `wellFormed`, the run and role to each of the five sources,
  the Claude Code per-transcript context, the one-time re-read to `runSync`, and migration 003 with the columns,
  index and `usage_run` view, mirrored in `01-schema.sql`. (R3, R4, R5)
- [x] Write the tests of reads: the read record, its key and `tokens` rounding up, code points counted for text
  outside the BMP; `relativePath` inside, outside, relative to an OpenCode session directory, and with root detection
  off; the Claude Code classifier on each outcome, `api-request-blob` records ignored, a call and its result in two
  syncs, a ranged call that returns the whole file not whole, a file over the line limit not whole; the OpenCode
  classifier on each outcome for 1.x and 2.x, a part completed after a sync recorded by the next, a converted
  database giving one read per call; a home's read filed under its project with a path relative to its container
  directory after a `cd`, and a malformed one dropped; reads in the archive and outbox, recorded once over a re-read,
  a backfill and two overlapping syncs, restored and compacted; the schema parity of `usage_read`. (R1, R2, R4, R10)
- [x] Build the reads: `record.js`, `reads-path.js`, `claude-code-reads.js`, `opencode-reads.js`, the two sources,
  `wellFormedRead`, the store and archive for reads, routing and shipping in `runSync`, `upsertReads`, the counts in
  the CLI, and migration 004 mirrored in `01-schema.sql`. (R1, R2, R4)
- [x] Write the tests of `doctor` and the contract: "reads recorded" passing on a synced store, failing and naming
  an unrecorded read and an unrecognised result, leaving out failed, directory, image, PDF and pending calls,
  ignoring calls after the last sync's start, absent with both sources disabled; `--since` accepting a date, a
  date-time with `Z`, with an offset and without a zone, and refusing `2026-02-30` and text; the document from rows:
  its keys, `role` null, `reads_recorded` false with empty `reads` for Codex, Junie and Antigravity, an empty
  `reads` for a run without reads, the order of runs and reads, the time format; the CLI exiting with 2 and a reason
  on a bad time, and with 1 and a reason on standard error and nothing on standard output for a missing DSN and for
  a DSN that refuses the connection. (R6, R8, R10)
- [x] Build `reads-contract.js`, the contract queries in `PostgresSink`, the `reads` command and its usage text,
  `sync:last_run_started` in `runSync`, the "reads recorded" check, and `usage_read` and `usage_run` in
  `schemaGaps`. (R6, R8)
- [x] Add the dashboard row by hand: the three weekly median series per harness and role and the table of files read
  most, honouring `$device` and `$harness`, with the descriptions; check that the file still parses as JSON and that
  no other line changed. (R7)
- [x] Update `README.md`: what is recorded of a run and a read, the key of a read, the run's project directory and
  relative paths, `harness-usage reads` and its contract with the document, the limits (the OpenCode multi-step
  first call, the shortened line counted whole, reads a later sync picks up, the current week still rising, roles of
  Codex and Antigravity main sessions, first call and run that follow a harness and do not compare harnesses), the
  command under "Commands", the new tables and archive directory, the "reads recorded" check, the one-time re-read on
  the first sync and its archive lines, and migrations 003 and 004 to apply before the devices run the new agent.
  (R9)

## Verification

- [x] `npm test` in `agent/` passes at each commit point but the test-only ones, where only the new tests fail
- [x] On copies of the sandbox's `~/.claude/projects` and `opencode.db` in a temporary directory, with a
  config and data directory there and `--no-ship`: `sync` records reads and runs, a second `sync` records nothing
  new, and `doctor --only "reads recorded"` passes. The live installation and its data are not touched
- [x] `npx agentrite wrap` on the changed Markdown files, and `npm run check-changes`

## Commit Points

- [x] `feature-0012 Archive and outbox per record kind`: the refactor
- [x] `feature-0012 Test runs and roles`: their tests, failing
- [x] `feature-0012 Record the run and role of usage events`: their code and migration 003
- [x] `feature-0012 Test reads`: their tests, failing
- [x] `feature-0012 Record the reads of Claude Code and OpenCode`: their code and migration 004
- [x] `feature-0012 Test doctor and the reads contract`: their tests, failing
- [x] `feature-0012 Add the reads command and doctor check`: their code
- [x] `feature-0012 Show runs and reads on the dashboard`: the dashboard
- [x] `feature-0012 Document runs and reads`: the README
