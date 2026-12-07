# Read Codex usage

## Approach

A fourth source, `agent/src/sources/codex.js`, sits beside the Claude Code, OpenCode and Junie sources and plugs into
the same pipeline as Junie did in unit 0001: `sync.js` iterates it, `homes.js` gives it its layout, `config.js` its
defaults, and `doctor.js` imports its listing and parsing functions rather than re-implementing them.

Each rollout file, `<root>/<YYYY>/<MM>/<DD>/rollout-*.jsonl`, is read incrementally with the shared
`readAppendedLines` of `appended-lines.js`, from its `(inode, byte offset)` cursor in `cc_cursor`, and only its
complete lines are used (R8). Telling one file from another by device and inode, and keeping the path reached without
a symlink, is the decision `junie.js` already makes for `events.jsonl`. It is extracted into a shared module in a
refactoring commit that changes no behavior, and then reused by the Codex reader, so that a rollout file has one
resume point however many paths, within a root or across the inputs, reach it (R8, R10).

A record needs fields of lines that come before it: the first `session_meta` (provider, `cwd`, `git.branch`,
`source`), the last `turn_context` (model) and the last `thread_settings_applied` (service tier). A run that resumes
inside a file has not read those lines, and reading the file's prefix again would break "reads only what was added"
(R8): a rollout of 105 lines in the sandbox is 485 KB. So the reader keeps a **context** per file:
`{ provider, cwd, gitBranch, agent, model, serviceTier }`, updated as each complete line is read, and stores it in the
`kv` table under `watermark:codex:<path>` as JSON `{ inode, offset, context }`, where `inode` and `offset` are those of
the file's cursor once the read has ended. The key starts with `watermark:`, so `resetCursors()` deletes it together
with the cursors on `backfill`. The context is stored inside the extraction transaction of `sync.js`, right after the
cursor, and only when the read of the file ran to its end, so neither is stored without the other. When a run starts
on a file:

* the context starts empty when the first line read starts at offset 0 (no cursor, `full`, a new inode, a file that
  shrank)
* otherwise it is the stored context, which is used only when its `inode` and `offset` equal the cursor's. When they
  do not, the file is read again from its start, with `full` for that file, and nothing is counted twice, since the
  key is the record's own `response_id`

The parser turns one `token_usage_record` line and the context into one event (R1 to R7): the record's `session_id`
and `response_id` as the key, the line's `timestamp` as `ts`, the token mapping of R3, the model of the context with
`-fast` when its tier is `priority`, and `agent` and `is_sidechain` as R7 has them. It never throws. It gives no event
for a record without a `response_id` (R2), and none for one that lacks the shape to be keyed and counted: a
`session_id` that is not a non-empty string, a `timestamp` that is not a valid date, or a counter of `usage` that is
present and not a non-negative safe integer. `doctor` counts both kinds apart (R11). A record before any
`turn_context` has a null model, and one in a file without `session_meta` a null provider, project and agent; such an
event is recorded, as R1 has every record recorded, and is reported as unpriced as any other.

`doctor` gets a check `codex sessions` after `junie sessions`, extends `extra homes` with a Codex event count per
home, and adds the Codex provider and model pairs, of the device's own rollouts and of the extra homes', to `models
priced`, as it does for Junie (R11). Its reconciliation sums the six raw counters of `usage` over every
`token_usage_record` line of a file, with or without a `response_id`, and holds them against the
`thread_token_usage` of the file's last record.

The two items of "Beyond the request" were not taken up by the human, so `archived_sessions` is not read and
`CODEX_HOME` is not honoured.

Tests never read the real `~/.codex`: `scratch()` points the Codex source at a directory of its own, and every Codex
test builds its rollouts under a temporary directory (R13).

## Files

- `agent/src/sources/file-identity.js` (new): `fileIdentity(path)`, and the keeping of one path per file, taken from
  `junie.js`
- `agent/src/sources/junie.js`: uses the shared module, no change of behavior
- `agent/src/sources/codex.js` (new): `extractCodex`, `listRollouts`, `parseRolloutLine`, `summarizeHomeRollout`
  and `reconcileRollouts`
- `agent/src/homes.js`: `codex` in `LAYOUT` (`.codex/sessions`) and `OWN_DEFAULT` (`src.root || "~/.codex/sessions"`)
- `agent/src/config.js`: `sources.codex` default `{ enabled: true, root: "~/.codex/sessions", billing: "free" }`
- `agent/config.example.json`: the `codex` source, and `.codex/sessions` in the `//homes` text
- `agent/src/sync.js`: `codex: extractCodex` in `SOURCES`
- `agent/src/record.js`: what `message_id` is for Codex, in the header comment
- `agent/src/doctor.js`: the `codex sessions` check, Codex in `extra homes` and `models priced`, `cxEnabled`,
  `cxRoot` and `cxScan()` on the context
- `agent/test/helpers.js`: `scratch()` gives the Codex source a root of its own, and helpers that write a rollout file
- `agent/test/codex.test.js` (new): the reader, the mapping, the context across runs, homes
- `agent/test/doctor.test.js`: the new check, the extra homes count, models priced, the check count
- `agent/test/homes.test.js`: `inputsFor("codex", ...)`
- `README.md`: the Codex source

## Tasks

- [x] Move `identityOf` from `agent/src/sources/junie.js` into the new `agent/src/sources/file-identity.js` as
  `fileIdentity(path)` (device and inode of `stat` with `bigint`, as `"<dev>:<ino>"`), together with the two choices
  `junie.js` makes with it: `keepUnlinked(byIdentity, identity, listed)`, which sets `listed` (an object with
  `viaLink`) in the map when the identity is absent or the kept entry was reached through a link and `listed` was not,
  and `firstPerFile()`, which returns a filter that passes an entry only the first time its `fileId` is seen.
  `listSessions` and `sessionsToRead` of `junie.js` use them. The Junie tests pass unchanged. Commit it alone as
  `feature-0002 Share the identity of a file between the sources that list files` (R8, R10)
- [x] In `agent/test/helpers.js`, set `sources.codex` in `scratch()` to `{ enabled: true, root: <scratch>/codex,
  billing: "free" }` and return it as `codexRoot`, so that no CLI test reads the real `~/.codex`; add
  `codexRollout(root, { date, name, lines })`, which writes `<root>/<YYYY>/<MM>/<DD>/<name>` from a list of objects,
  and line builders in Codex's shape: `codexSessionMeta(over)` (`id`, `cwd`, `git.branch`, `model_provider` `openai`,
  `source` `cli`), `codexTurnContext(model)`, `codexThreadSettings(serviceTier)` (an `event_msg` of type
  `thread_settings_applied`), `codexUsageRecord(over)` (with `session_id`, `thread_id`, `turn_id`, `response_id`,
  `usage`, `turn_token_usage`, `thread_token_usage`) and `codexTokenCount()`, each line with a `timestamp` and an
  `ordinal` (R13)
- [x] Write `agent/test/codex.test.js` with these tests, which fail until the reader exists:
    - a file with `session_meta`, `turn_context`, three `token_usage_record` and two `token_count` lines gives three
      events with `harness` `codex`, `session_id` the record's `session_id` and `message_id` its `response_id`, and
      no event for a `token_count` line (R1, R2)
    - a record without `response_id` gives no event, and the others in the file are recorded (R2)
    - the token mapping on `input_tokens` 1000, `cached_input_tokens` 600, `cache_write_input_tokens` 100,
      `output_tokens` 300, `reasoning_output_tokens` 120: `input_tokens` 300, `cache_read_tokens` 600,
      `cache_write_5m_tokens` 100, `cache_write_1h_tokens` 0, `output_tokens` 180, `reasoning_tokens` 120; input and
      output floored at 0 where the subtraction would go below it; a counter missing from `usage` counted as 0; a
      record with every counter 0 recorded (R3)
    - `model` is that of the last `turn_context` before the record, so a model changed between turns gives each
      record its own; `-fast` is appended after a `thread_settings_applied` with `service_tier` `priority`, and no
      longer after a later one with `default`; `provider` is the `model_provider` of the first `session_meta` (R4)
    - `ts` is the record line's `timestamp`, and a second read of the file in full gives identical events (R5)
    - `project` is the first `session_meta`'s `cwd` resolved to its repository root, and the raw `cwd` with
      `detectRoot` off; `git_branch` is its `git.branch`, null without one (R6)
    - `agent` is the `source` string (`cli`, `exec`, `vscode`); in a subagent's file, whose first `session_meta` has
      the subagent `source` with `agent_role` `reviewer` and whose second is a copy of the parent's with `source`
      `cli`, `agent` is `reviewer`, the provider, project and branch are those of the first, and `is_sidechain` is true
      for a record whose `thread_id` differs from its `session_id` and false otherwise (R7)
    - a second run yields only the records appended since the first, and with the model, tier, provider, project and
      agent of lines read in the first run; an unterminated last line is yielded on the run after it is completed; a
      file reached through a symlinked day directory as well as directly is read once and keeps its cursor under the
      direct path; a file in two inputs is read once; the first run reads every file already on disk (R8)
    - the stored context: when it is missing or its offset differs from the cursor's, the file is read from its
      start and gives the same events as a full read; after a file is replaced by another with a new inode, the new
      file's first records take no model from the old one; after `full`, the context is rebuilt from the start (R8)
    - a line that is not JSON, a `token_usage_record` without `payload`, and records whose `session_id` is missing,
      whose `timestamp` is not a date, or whose counter is a string or negative give no event and no error, and the
      other records of the file are recorded (R1, R10)
    - `enabled: false` reads neither the device's rollouts nor a home's, and `billing` set on the source is the
      billing of a home's events after `runSync` through the CLI with `--no-ship` (R9)
    - a home's rollouts are read under `.codex/sessions` and filed under the home's `project`; a rollout that is a
      symlink out of the home is not read; a home whose `.codex` links out of it gives nothing; an event beyond the
      bounds of `wellFormed` is dropped and the rest of the file kept; an unreadable rollout is skipped and the other
      files read, its cursor not stored; a home that is also reached through a second entry is read once (R10)
    - the test file sets no `HOME` of its own and reads nothing outside its temporary directories, so it passes with
      `HOME` empty (R13)
- [x] Also in `agent/test/codex.test.js`: a record before any `turn_context` and without `session_meta` is recorded
  with no model, provider, project or agent, and the stored context carries over two runs of the CLI and a `backfill`
  (R4, R8)
- [x] Add to `agent/test/homes.test.js` that `inputsFor("codex", config)` gives the configured root, then
  `<home>/.codex/sessions` per home (R9, R10)
- [x] Commit the tests above (commit point 2)
- [x] Move into `agent/src/homes.js` the two rules for a home's input that the Codex reader would repeat:
  `listInput(input, list, pathOf)`, which in a home keeps only files of that home and gives nothing for a root that
  cannot be listed, taken from `transcriptsOf` of `claude-code.js` and `sessionsOf` of `junie.js`, and
  `homeEvents(events, project)`, taken from `junie.js`. No change of behavior, the tests of both sources pass
  unchanged. Commit it alone (R10)
- [x] Add `codex` to `LAYOUT` and `OWN_DEFAULT` in `agent/src/homes.js`, `sources.codex` to the defaults in
  `agent/src/config.js`, and the `codex` source to `agent/config.example.json` with an `//enabled` note as Junie's
  has, and `.codex/sessions` named in the `//homes` text (R9, R10)
- [x] Write `agent/src/sources/codex.js`, with a header comment on the format and the decisions of the spec it
  implements:
    - `listRollouts(root)`: the files named `rollout-*.jsonl` three directory levels under `root`
      (`<YYYY>/<MM>/<DD>`), directories followed when they are symlinks, each file once by `fileIdentity`, keeping a
      path reached without a symlink, as `{ path, fileId }`. A missing root is empty, an unreadable directory below
      it skipped. Shared with `doctor` (R8, R11)
    - `nextContext(context, record)`: the context after one parsed line: the first `session_meta` sets `provider`
      (`model_provider`), `cwd`, `gitBranch` (`git.branch`) and `agent` (`source` when a string, else
      `source.subagent.thread_spawn.agent_role`, else null), and a later `session_meta` changes nothing; a
      `turn_context` sets `model`; an `event_msg` of type `thread_settings_applied` sets `serviceTier` from
      `thread_settings.service_tier`. It returns a new object and does not mutate its argument (R4, R6, R7)
    - `parseRolloutLine(line, context)`: `{ record, event }` where `record` is the parsed line or null, and `event` is
      the event of a `token_usage_record` with the shape the Approach gives, or null. Never throws (R1 to R7)
    - `extractCodex({ store, config, full })`: for each input of `inputsFor("codex", config)`, each rollout file
      once across inputs (`firstPerFile`), the complete lines of `readAppendedLines` with the context handling and
      `kv` storage the Approach gives; the device's own events get `projectRootOf(cwd)` unless `detectRoot` is off, a
      home's events the home's `project` and pass `wellFormed`, a home's root that cannot be listed or file that
      cannot be read is skipped without stopping the sync, and in a home only a path `fileInHome` accepts is read
      (R6, R8, R10)
    - `summarizeHomeRollout(path)`: the events a home's file gives, read in full as the extractor reads it with no
      store, counted after `wellFormed`, with their provider and model pairs; rejects when the file cannot be read.
      For `doctor` (R10, R11)
- [x] Add `codex: extractCodex` to `SOURCES` in `agent/src/sync.js` after `junie`, and say what `message_id` is for
  Codex in the header comment of `agent/src/record.js` (R1, R9)
- [x] Run `npm test` in `agent/`: everything passes (R13)
- [x] Commit the source (commit point 3)
- [x] Add to `agent/test/doctor.test.js`, failing until the check exists:
    - `CHECK_NAMES` holds 24 checks, with `codex sessions` directly after `junie sessions`
    - `codex sessions` is null when the source is disabled, fails with "path not found" when the root is missing, and
      passes on two files whose last record's `thread_token_usage` equals the sum of their records' `usage`, its
      detail giving the number of rollout files and of records
    - its detail counts a record without `response_id`, which takes part in the sum, and a record without the shape
      to be keyed, apart; neither fails it
    - it fails and names the file when one counter of the last record's `thread_token_usage` differs from the sum,
      and when a file holds `token_count` lines and no `token_usage_record` line; a file with neither passes
    - `extra homes` gives the Codex event count of a home, and fails naming the file when a home's rollout is not a
      file inside its home or cannot be read
    - `models priced` includes the Codex pairs, `openai/gpt-6.1-sol-fast` among them, of the device's rollouts and of
      a home's
  (R11)
- [x] Also in `agent/test/doctor.test.js`: a last record without `thread_token_usage` fails `codex sessions` (R11)
- [x] Commit the doctor tests (commit point 4)
- [x] In `agent/src/doctor.js`, extract what the Codex check of the extra homes would repeat: `skippedFiles(home,
  paths, read)`, which reads each file as an extractor does and names those it would skip, used for transcripts and
  Junie sessions, and `oncePerHome(summarize)`, the memo of one read per home. No change of behavior: the doctor tests
  of before commit point 4 pass unchanged. Commit it alone (R11)
- [x] Add `reconcileRollouts(root)` to `codex.js`: every file of `listRollouts` read in full with `parseRolloutLine`
  and the context, returning the number of files, of `token_usage_record` lines, of those without a `response_id`, of
  those without the shape to be keyed, the provider and model pairs of the events, and the mismatches, each naming
  the file: the six raw counters of `usage` summed over every `token_usage_record` line against the
  `thread_token_usage` of the last one, a last record without `thread_token_usage` included, and a file with
  `token_count` lines and no `token_usage_record` line (R11)
- [x] In `agent/src/doctor.js`, add `cxEnabled`, `cxRoot` and a memoised `cxScan()` to the context, and register
  `codex sessions` after `junie sessions`, failing on any mismatch and naming the first, absent when the source is
  disabled and failing with "path not found" when the root is missing (R11)
- [x] Extend `checkExtraHomes` with the Codex rollouts of each home when the source is enabled, read once per home
  and memoised on the context as `junieHome` is: list them with `listRollouts`, name a file that is not inside its
  home, count events with `summarizeHomeRollout`, name a file that cannot be read, and add `<n> codex events` to the
  home's line (R10, R11)
- [x] Add the Codex pairs of the device's own rollouts, from `cxScan()`, and of each extra home to
  `checkModelsPriced` (R4, R11)
- [x] Run `npm test` in `agent/`: everything passes
- [x] Commit the doctor change (commit point 5)
- [x] Update `README.md` (R12):
    - the opening paragraph and the diagram name Codex and `~/.codex/sessions`
    - a section "The Codex source" after the Junie one: where it reads (`rollout-*.jsonl` under
      `~/.codex/sessions/<YYYY>/<MM>/<DD>`, `sources.codex.root`, `enabled` and `billing`), the key (`session_id` and
      `response_id`, a record without one skipped and counted by `doctor`), why `token_count` lines are ignored (they
      repeat and have no id), the token mapping with the floor at 0 and the cache writes as 5-minute ones, the model
      from the last `turn_context` with `-fast` for the `priority` tier, `project`, `git_branch`, `agent` and
      `is_sidechain`, that a resumed run carries the file's session and model fields in the store, and the known
      limits of the spec; and that a Codex home holds the login in `.codex/auth.json`, so a copy of one is kept
      private
    - under "Extra homes": `.codex/sessions` is read too
    - under "`doctor` checks": `codex sessions`, the Codex count of `extra homes`, and that `models priced` reads
      Codex, the extra homes' included
    - under "Data model": what `message_id` is for Codex
    - the `cc_cursor` and `kv` rows of the table under "Inspecting the local store": rollout files have cursors too,
      and `kv` holds their contexts
- [x] Run `npx agentrite wrap README.md` and the Markdown files of the unit, and commit (commit point 6)

The review of `a8ffea7` added these:

- [x] Add tests that fail until the fixes: a `usage` that is an array gives no event (`S2`); `codex sessions` fails on
  a `thread_token_usage` that is not an object holding the six counts, and on a record's `usage` that is not one of
  counts (`S3`); it names every file that does not reconcile (`S4`); `models priced` leaves out records without tokens,
  of the device and of a home (`S5`). Assert in the CLI test of the context what the second sync stored, before the
  `backfill` (`P1`). Commit them
- [x] Fix `S2`, `S3`, `S4` and `S5` in `codex.js` and `doctor.js`. `codex sessions` names every mismatch, not only the
  first as the task above had it. Commit
- [x] Rename the one-character variable in `doctor.js` (`C2`), and remove the em dash of the header comment of
  `helpers.js` and wrap the over-long line of this plan (`C1`). Commit

The review of `f729c1f` added these:

- [x] Add a test, failing until the fix, that a rollout reached only through a symlink keeps its resume point when
  another symlink takes its place (`S6`, R8). Commit it
- [x] Keep the resume point of a rollout, its cursor and context, under its real path: `listRollouts` gives it as
  `realPath` beside the listed `path`, which `doctor` goes on naming (`S6`). Commit
- [x] Give the tests one all-zero Codex usage in `helpers.js` (`C3`). Commit
- [ ] Add the known limit of hard-linked rollout files to the README (`P2`). Commit

## Verification

- [x] `npm test` in `agent/` passes, also run as `HOME=$(mktemp -d) npm test` (R13)
- [x] Copy a real Codex home (`~/.codex` of the sandbox the implementer runs in, holding at least one rollout file
  with usage) to a temporary directory, without `auth.json`. Run `harness-usage sync --no-ship` with
  `HARNESS_USAGE_CONFIG` pointing at a config whose `sources.codex.root` is the copy's `sessions` and the other
  sources disabled, and `HARNESS_USAGE_DATA_DIR` at a temporary directory. Then `harness-usage doctor --only "codex
  sessions"` against the same config passes, the number of events stored equals the records with a `response_id`,
  and per session the stored `input_tokens + cache_read_tokens + cache_write_5m_tokens` and `output_tokens +
  reasoning_tokens` equal the `input_tokens` and `output_tokens` of the last record's `thread_token_usage` of each of
  its files, where every record has a `response_id`. A second
  sync stores nothing new. Record the counts in `record.md`. The live installation is not touched (R13)

## Commit Points

- [x] `feature-0002 Share the identity of a file between the sources that list files`: the refactoring of
  `junie.js`, every test passing
- [x] `feature-0002 Add the tests of the Codex reader`: the helpers, `codex.test.js` and `homes.test.js`, the new
  tests failing
- [x] `feature-0002 Share the rules for a home's input`: the refactoring of `homes.js` and the sources
- [x] `feature-0002 Read Codex rollout files`: the source, its configuration and its place in the sync
- [x] `feature-0002 Add the tests of the Codex doctor check`: the new doctor tests failing
- [x] `feature-0002 Share the reading of a home's files in doctor`: the refactoring of `doctor.js`
- [x] `feature-0002 Check Codex in doctor`: the check, extra homes and models priced
- [x] `feature-0002 Describe the Codex source in the README`
