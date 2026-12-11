# OpenCode 2 usage recorded outside its messages is counted

## Approach

The fix adds one usage event per `session_v2` session, the remainder, computed on every sync from the session's
rollup and the messages the source records for it. Everything is read from the same database, in the same read-only
open, as the messages are. Nothing in the message path, the watermarks or the read parts changes.

### What the planning found in the tree and in the client's database

These were checked while planning, read only, on the client's live OpenCode 2.4.5 database and on the tree at
`669a19e`:

* The database is in WAL mode. `session_v2` has `model text` and `time_created integer NOT NULL`, besides the
  `tokens_*` rollups. Every one of its 434 rows has a `model` that is text, as
  `{"id":"gpt-6.2-sol","providerID":"openai","variant":"high"}`: the shape of a 2.x message's `data.model`
* Every id of `message` (10,230) and of `session_message` (11,447) starts with `msg_` and holds no `:`
* `session_message` has the index `(session_id, type, seq)`, and `seq` is unique per session
* Parsing the `data` of every assistant row, 10,230 of 1.x and 9,964 of 2.x, takes 0.33 s. A 2.x row's `data`
  averages 25 KB
* On a read-only `DatabaseSync` of a WAL database, `BEGIN` holds one snapshot: a row another connection commits
  after the first read is not seen until `ROLLBACK`
* The test fixture's price table (`test/fixtures/models.json`) prices `anthropic/claude-sonnet-5` and
  `anthropic/claude-opus-5`, and no `openai` model
* `doctor` exits 1 when a check fails

### The pure part: `sources/opencode-remainder.js`

A new module, beside `opencode-reads.js`, holds what needs no database:

* `COUNTERS`, the mapping of each rollup column to the event field it fills: `tokens_input` to `input_tokens`,
  `tokens_output` to `output_tokens`, `tokens_reasoning` to `reasoning_tokens`, `tokens_cache_read` to
  `cache_read_tokens` and `tokens_cache_write` to `cache_write_5m_tokens`. `cache_write_1h_tokens` is always 0
* `emptySums()`, the event token fields at 0, and `withEvent(sums, event)`, which returns the sums with an event's
  token fields added and leaves its arguments as they were
* `remainderOf(rollup, sums)`: the event fields of the rollup less the sums, or null where the sums exceed the
  rollup in any counter. All zero where they are equal
* `remainderMessageId(sessionId)`: `remainder:<session id>`. OpenCode's message ids start with `msg_` and hold no
  `:`, so none can equal it
* `toRecord(computed, stored)`: whether a computed remainder event is yielded. With no stored event, only where
  `hasTokens(computed)`. With one, only where `samePricingInputs(stored, computed)` is false: the tokens, provider or
  model differ. Both functions are the existing ones of `pricing.js` and `valuation.js`

### The reading: `sources/opencode.js`

* `inOneState(db, work)` runs `work()` between `BEGIN` and `ROLLBACK`, so that every query of `work` reads one state
  of the database. It is called only by the three callers below and never nested
* `SESSION_V2_QUERY` reads `id`, `directory`, `parent_id`, `time_created`, `model` and the five rollups of
  `session_v2`, keeping a row only where `id` is text, `time_created` is an integer from 0 to
  `Number.MAX_SAFE_INTEGER`, and each rollup is an integer from `-Number.MAX_SAFE_INTEGER` to
  `Number.MAX_SAFE_INTEGER`, so that node:sqlite never fetches a value it throws on. `directory` and `parent_id` are
  passed on when text and read as NULL otherwise, and `model` likewise. The one query serves the client's database
  and a home's: OpenCode always writes such rows, and a malformed row is left out in both
* `messageSums(db, schema, roles, { home })` returns, per part, a Map from session id to the sums of the events
  extraction makes of that part's message rows: the rows of `messageQuery`, or of `homeMessageQuery` for a home, read
  from 0, each through `toEvent`, and for a home kept only where `wellFormed`. Each field is added as
  `tokenCount(value)`, the rule `makeEvent` stores a token count by, which `record.js` now exports under that name
  (its `int`). So the sums are of exactly the rows extraction records, with the values it stores
* `sessionRemainders(db, sums)` takes the result of `messageSums`, so that `reconcile` parses the messages once for
  both parts, and returns, for each row of `SESSION_V2_QUERY`, the row, its message sums (its 1.x sums plus its 2.x
  sums, as extraction reads both parts for a converted session) and its `remainderOf`. It makes no transaction of its
  own
* `remainderModelOf(db, session)`: `modelOf({ model: parseJson(session.model) }, "v2")`, the rule of a 2.x message,
  unchanged. Where that names no model, the assistant rows of `session_message` of the session whose `data` is text,
  by `seq` descending, each through the same rule, the first that names a model. Else a null provider and model
* `remainderEvent(entry, roles, model)` builds the raw event: `harness`, `session_id` and `run` the session id,
  `message_id` from `remainderMessageId`, `ts` the session's `time_created`, the provider and model, `agent` null,
  `project` the session's `directory`, `git_branch` null, `is_sidechain` `Boolean(parent_id)`, `role` from `roles`,
  and the counters of the remainder, all 0 where `remainderOf` gave null
* `remainderEvents(db, schema, roles, { home })` is `inOneState` around `sessionRemainders` and the model of each,
  and returns the events of every session, for a home only those that are `wellFormed`. A database with no 2.x part
  has none

### Where the events go

* `extractDatabase`, the client's own database: after the message loop of the parts, for each of `remainderEvents`
  whose `toRecord(event, store.storedEvent(eventKey(event)))` holds, `project` is resolved with `projectRootOf` when
  `detectRoot` is on, as a message's is, and the event is yielded. No watermark bounds it, so the first sync after the
  fix records every session's remainder, and a title that does not move `time_updated` is seen
* `readHomeDatabase` returns `remainders` beside `events`, from `remainderEvents` with `home`. `extractHomeDatabase`
  sets each one's `project` to the home's, as for its messages, and yields those for which `toRecord` holds
* `runSync` and `backfill --dry-run` take the events as they take every event: `ingestEvent` values a new or changed
  one at ingest and keeps a stored valuation where the inputs are the same, and a null model with billing other than
  `local` is reported as unpriced. Neither changes

### `doctor`

`reconcile(dbPath)` reads in one `inOneState`, with `roles` as `rolesOf` gives them:

* 1.x: each row of `session` against the 1.x sums of `messageSums`, counter by counter, as today, so the 1.x part
  counts the rows extraction records and their tokens as it stores them
* 2.x: `sessionRemainders`. A session reconciles where `remainderOf` is not null and its message sums plus its
  remainder equal its rollup in every counter. A session whose messages exceed the rollup is a mismatch with `got`,
  the sums, and `want`, the rollup. A row of `session_v2` that `SESSION_V2_QUERY` leaves out counts toward the total
  and is a mismatch with `{ session: <id as text>, unreadable: true }`. The result gains `remainders`, the number of
  sessions whose remainder is not zero in every counter, and `remainderTokens`, its sum per counter

`checkOpenCodeReconciliation` keeps its 1.x text and writes the 2.x part as `2.x: <ok>/<total> sessions reconcile
(1.x messages plus 2.x-only messages plus the remainder vs session_v2 rollups); <n> with a remainder of <total>
tokens (input <i>, output <o>, reasoning <r>, cache read <cr>, cache write <cw>)`, then the first mismatch as today.

### The bound of the recomputation

None beyond one pass. The spec has every sync compute every session's remainder, and a title does not move
`time_updated`, so every sync parses every assistant row once more: 0.33 s on the client's database against a
5-minute timer. The verification measures it on the copy.

### The order of the work

The tests come first, in one commit at which only they fail. The tests of the new behavior go in a new file,
`test/opencode-remainder.test.js`, which imports the new module and so fails to load until it exists: no test of
existing behavior lives in it. The tests that `doctor.test.js` and `sources.test.js` already hold and whose assertion
the fix changes are updated there in the same commit, and import nothing new.

## Files

- `agent/src/sources/opencode-remainder.js`: new. The counters, the remainder, its message id and the record decision
- `agent/src/sources/opencode.js`: `inOneState`, `SESSION_V2_QUERY`, `messageSums`, `sessionRemainders`,
  `remainderModelOf`, `remainderEvent`, `remainderEvents`; the remainders in `extractDatabase`, `readHomeDatabase`
  and `extractHomeDatabase`; `reconcile` on the shared sums, with `V1_MESSAGES` and `reconcilePart` removed; the
  header comment, which says per-message sums reconcile with the rollup
- `agent/src/record.js`: export `int` as `tokenCount`
- `agent/src/doctor.js`: the 2.x detail of `checkOpenCodeReconciliation` and its comment
- `agent/test/helpers.js`: `openCodeDb` gives `session_v2` a `model` and a `time_created` column
- `agent/test/opencode-remainder.test.js`: new. The tests of requirement 11
- `agent/test/sources.test.js`: the assertions of the two reconcile tests whose sessions now have a remainder
- `agent/test/doctor.test.js`: the reconciliation check's detail, its failing case, and the check on each case
- `README.md`: the OpenCode paragraph under the sources, and the `doctor` entry of "opencode reconciliation"

## Tasks

### The tests

- [x] In `openCodeDb`, give the 2.x `session_v2` a `model TEXT` and a `time_created INTEGER NOT NULL` column, filled
  from a session's `model` (JSON-encoded unless it is a string, NULL by default) and `time_created` (by default
  1795000000000), and leave the 1.x `session` as it is. (R11)
- [x] Regression test, through the CLI in a `scratch()` sandbox: a 2.x-only database with the example session, one
  assistant message of 7,377 input and 15 output tokens and a rollup of 7,854 and 64, whose `model` is
  `anthropic/claude-sonnet-5`. `sync --no-ship` stores an event `remainder:<id>` of 477 input and 49 output tokens and
  0 otherwise, and `doctor --only "opencode reconciliation"` exits 0. Without the fix it fails on both. (R1, R9, R11)
- [x] Unit tests of `remainderOf`: a rollup above the sums in one counter and equal in the others, equal in all (all
  zero), and below in one counter while above in another (null). Of `remainderMessageId`. Of `toRecord`: none stored
  with tokens and without, stored with the same tokens and model, with other tokens, with another model, with another
  provider. (R1, R2, R5, R7, R11)
- [x] A session with a title's remainder, read with `extractOpenCode` from an empty store: one remainder event with
  the session's `session_id` and `run`, the role of its first assistant message, its directory as `project`,
  `is_sidechain` true for a session with a `parent_id`, `agent` null, `git_branch` null, `ts` its `time_created`,
  provider and model of its `model`, and the counters of requirement 1, reasoning and cache write included. A second
  read of the same database gives an equal event. (R1, R2, R3, R4, R11)
- [x] Through the CLI, `billing` `api`, model `anthropic/claude-sonnet-5`: (R5, R6, R7, R10, R11)
  - a session whose remainder grows between two syncs: the second records the event as changed with the new tokens
    and a new `priced_at`
  - a session with no remainder: no remainder event
  - a session whose messages exceed the rollup: no remainder event
  - a stored remainder whose messages then grow to equal the rollup, and one whose messages then exceed it: the event
    is changed to zero in every counter, and is still stored
  - a session whose model changes between two syncs with its tokens the same: the event is changed to the new model
    and priced again
  - a session whose messages and rollup grow by the same tokens: the new message is recorded, and the remainder event,
    `priced_at` and cost included, is the same as stored and gets no new archive line
  - a rollup raised after a sync with no message updated, so the watermark is past every message: the next ordinary
    sync records the remainder
- [x] A session with no model: `session_v2.model` NULL, and one whose `model` is not JSON, each with assistant rows
  where the latest by `seq` names `anthropic/claude-opus-5` and an earlier one another model, take the latest's.
  With no row naming one, the event has a null provider and model, and a CLI `sync` with `billing` `api` reports it as
  unpriced. (R3, R8, R11)
- [x] A converted session, 1.x messages and `session` beside its `session_v2` row, whose 2.x rollup exceeds its 1.x
  messages' sum by a title's tokens: one remainder event of the difference, and its 1.x events are yielded as before.
  (R1, R10, R11)
- [x] `readHomeDatabase` of a home with, beside a session with a title's remainder: a row whose `tokens_input` is
  text, one whose `tokens_output` is beyond `Number.MAX_SAFE_INTEGER`, one whose `time_created` is text and one
  whose `time_created` is 1.5. Each is left out, the read does not throw, and the good session's remainder is in
  `remainders`. A session whose `time_created` is 0 and one in 2101 have no remainder there, and the others do. A
  session whose `model` is a number takes the model of its latest assistant row. `extractOpenCode` with the home in
  `homes` yields the remainder under the home's project. (R8, R11)
- [x] One state: a WAL test database and a read-only connection whose `prepare` is wrapped so that, once the
  `session_v2` query has run, a second connection commits a new assistant message and the matching rise of the
  rollup. `remainderEvents` gives the remainder of the state before the write. (R14)
- [x] `reconcile`, and `check("opencode reconciliation")` in `doctor.test.js`, on each case above: the count of
  sessions that reconcile, `remainders` and `remainderTokens`, the detail's text, a failure naming the session whose
  messages exceed the rollup, and an unreadable `session_v2` row counted as a mismatch. A 1.x message whose
  `tokens.input` is the text `"5"` counts 5, as extraction stores it, and one with `tokens: true` counts nothing, so
  the 1.x part reconciles where extraction does. (R9, R11)
- [x] Update the existing assertions whose sessions now have a remainder: in `sources.test.js`, the reconcile test of
  1.x and 2.x (`n2` now reconciles with a remainder) and the R3 test (the short and the grown rollup now reconcile
  with a remainder, and a message above the rollup fails); in `doctor.test.js`, the reconciliation check's detail and
  its failing case, which becomes a rollup below the messages. (R9, R11)
- [x] Run `npm test` in `agent/` and confirm that only the new file and the updated assertions fail. (R11)

### The fix

- [x] Write `sources/opencode-remainder.js` as the Approach describes, and export `int` from `record.js` as
  `tokenCount`. (R1, R2, R5, R7)
- [x] In `sources/opencode.js`, add `inOneState`, `SESSION_V2_QUERY`, `messageSums`, `sessionRemainders`,
  `remainderModelOf`, `remainderEvent` and `remainderEvents`. (R1, R2, R3, R4, R7, R8, R14)
- [x] Yield the remainders in `extractDatabase` after the message loop, and return them from `readHomeDatabase` as
  `remainders` and yield them in `extractHomeDatabase`, each through `toRecord` against the stored event. (R5, R6, R7,
  R8, R10)
- [x] Rewrite `reconcile` on `messageSums` and `sessionRemainders` in one `inOneState`, remove `V1_MESSAGES` and
  `reconcilePart`, and write the new 2.x detail in `checkOpenCodeReconciliation`. Update the comments of both and the
  header comment of `opencode.js`. (R9)
- [x] Run `npm test` in `agent/`, and again with `HOME` an empty temporary directory: every test passes. (R10, R11)

### The documentation

- [x] In the README's OpenCode paragraph, state that OpenCode 2 adds the usage of a session's title, compaction and
  generation requests to the session's rollup and to no message, and that the source records it as one event per
  session, the rollup less the messages, under the session's model and at its start. In the `doctor` entry, state
  that the 2.x part now compares the messages plus the remainder with the rollup, fails only where the messages exceed
  it, and reports the sessions with a remainder and their tokens. (R13)

### The verification on a copy

- [x] Copy the client's OpenCode database with node:sqlite's `backup()` from a read-only connection into a scratch
  directory outside the repository. Write a scratch config whose only enabled source is OpenCode on the copy, with
  the `billing` of the client's own configuration, `pricing.catalogDb` the copy and `postgres.dsn` null, and a
  scratch data directory, through `HARNESS_USAGE_CONFIG` and `HARNESS_USAGE_DATA_DIR`. Run the checkout's
  `bin/harness-usage`, never the installed one. (R12)
- [x] `sync --no-ship`, then compare, for each `session_v2` session that has no `session` row, the sum of its stored
  events with its rollup, counter by counter, with a script that is not kept. Each of those sessions matches. (R12)
- [x] `doctor --only "opencode reconciliation"` passes, 1.x and 2.x. (R9, R12)
- [x] A second `sync --no-ship` records 0 new and 0 changed, and `backfill --no-ship` records 0 new and 0 changed,
  so no stored event changes key or value. Time the second sync. If it takes over 5 s, stop and log it for the human.
  (R5, R10, R12)
- [x] Log in `record.md` the copy's path and time, the machine, the number of sessions with a remainder and their
  tokens, the doctor detail, the counts of the second sync and the backfill, and the time of the second sync. (R12)

## Verification

- [x] `npm test` in `agent/` passes, and passes with `HOME` an empty temporary directory
- [x] The copy's checks of "The verification on a copy" hold, as logged in `record.md`
- [x] `npm run check-changes` at the root passes

## Commit Points

- [x] `bugfix-0014 Add the tests of the remainder of a session's rollup`: the helper, the new test file and the updated
  assertions. Only those fail
- [x] `bugfix-0014 Record the usage OpenCode 2 adds to a session's rollup alone`: the fix and the ticked tasks
- [x] `bugfix-0014 Record the verification on a copy of the client's database`: the record entry, with `npx agentrite
  log --message`
