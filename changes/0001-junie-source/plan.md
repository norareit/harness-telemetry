# Read Junie CLI usage

## Approach

A third source, `agent/src/sources/junie.js`, sits beside the Claude Code and OpenCode sources and plugs into the same
pipeline: `sync.js` iterates it like the others, `homes.js` gives it its layout, `config.js` its defaults, and
`doctor.js` imports its listing and parsing functions rather than re-implementing them, as it does for the other two.

Each session directory's `events.jsonl` is read incrementally from a per-file `(inode, byte offset)` cursor, which is
what Claude Code transcripts already use. That logic is the same decision for both sources, so it is first extracted
from `claude-code.js` into a shared module, in a refactoring commit of its own that changes no behavior, and then
reused by the Junie reader. The shared reader yields each line with its byte offset, which the Junie reader needs for
the key (R2), and whether the line is complete, so that the Junie reader leaves an unterminated last line for the next
run (R8). Claude Code keeps reading that line as it does today.

The Junie reader, per sessions root (the device's own, then each extra home):

1. Lists the session directories, keeping one path per real path of `events.jsonl`, the one reached without a symlink
   where there is one, so that a file has one cursor (R8). In a home, only files that `fileInHome` accepts are read
   (R11)
2. Reads `index.jsonl` once into a map from `sessionId` to `{createdAt, projectDir}`, and per session `summary.json`
   when there is one, which wins over the index (R6)
3. Reads the new lines of `events.jsonl`. A response line gives one event per entry of `modelUsage`, keyed by
   `<byte offset of the line>:<index of the entry>` (R1, R2), with the token mapping of R3, the provider rule of R4,
   the timestamp rule of R5, and the agent and sidechain of R7

The time of an event is its response line's `timestampMs` (R5), and a response line without a finite one is not a
response. A session with response events and no `createdAt`, in neither `summary.json` nor `index.jsonl`, is left
unread (R9), and the `doctor` check counts it without failing (R12). Both follow the spec as corrected after the
approval.

The provider rule (R4) is a function of the model name, exported from `junie.js` for `doctor`. It is not shared with
Claude Code's `providerOf`, which defaults to `anthropic` and so encodes a different decision. The Antigravity unit,
built later, moves it to a shared module as its spec says. The two dated model names are filled in
`pricing-overrides.json` with the table's rates of `gpt-4.1` and `gpt-4.1-mini`, which have no cache-write rate.

`doctor` gets a check `junie sessions` after `opencode reconciliation`, extends `extra homes` with a Junie event count
per home, and adds the Junie models to `models priced` (R4, R12).

Tests never read the real `~/.junie`: the shared `scratch()` helper points the Junie source at a directory of its own,
and every Junie test builds its sessions under a temporary directory (R14).

## Files

- `agent/src/sources/appended-lines.js` (new): the incremental, cursor-based line reader extracted from
  `claude-code.js`
- `agent/src/sources/claude-code.js`: uses the shared reader, no change of behavior
- `agent/src/sources/junie.js` (new): `extractJunie`, `listSessions`, `parseResponseLine`,
  `providerFromModel`, `readIndex`, `readSummary`, `sessionMeta`, `summarizeHomeSession` and `reconcileSessions`
- `agent/src/homes.js`: `junie` in `LAYOUT` (`.junie/sessions`) and `OWN_DEFAULT` (`src.root || "~/.junie/sessions"`)
- `agent/src/config.js`: `sources.junie` default `{ enabled: true, root: "~/.junie/sessions", billing: "free" }`
- `agent/config.example.json`: the `junie` source, and `.junie/sessions` in the `//homes` text
- `agent/src/sync.js`: `junie: extractJunie` in `SOURCES`
- `agent/src/record.js`: what `message_id` is for Junie, in the header comment
- `agent/src/doctor.js`: the `junie sessions` check, Junie in `extra homes` and `models priced`, `jnEnabled` and
  `jnRoot` on the context
- `agent/pricing-overrides.json`: `openai/gpt-4.1-2025-04-14` and `openai/gpt-4.1-mini-2025-04-14`, each with a
  `//` comment entry saying why
- `agent/test/appended-lines.test.js` (new): the shared reader
- `agent/test/junie.test.js` (new): the reader, the timestamp rule, the provider rule, homes and the overrides
- `agent/test/helpers.js`: `scratch()` gives the Junie source a root under its own directory, and a `junieSession()`
  helper writes a session directory (`events.jsonl`, optional `summary.json`, optional `index.jsonl` entry)
- `agent/test/doctor.test.js`: the new check, the extra homes count, models priced, the check count
- `agent/test/homes.test.js`: `inputsFor("junie", ...)`
- `README.md`: the Junie source

## Tasks

- [x] Extract `readFileIncremental`'s cursor and line handling from `claude-code.js` into
  `agent/src/sources/appended-lines.js` as `readAppendedLines({ store, path, full })`, an async generator yielding
  `{ line, offset, complete }`: `offset` is the byte offset of the line's first byte, and `complete` is false only for
  a last line that the file, as `stat` saw it, does not end in a newline. It keeps today's behavior exactly: the same
  inode and size test on the cursor, the same `cc_cursor` table through `store.getFileCursor` and
  `store.setFileCursor`, the cursor stored after the last yielded line with an unterminated last line rolled back,
  and nothing stored when the generator is not run to the end. `fileEndsWithNewline` moves with it. `claude-code.js`
  feeds every yielded line, complete or not, to `keepFullest` as today. The Claude Code tests pass unchanged (R8)
- [x] Add `agent/test/appended-lines.test.js`: offsets of the lines from the start and from a cursor, an unterminated
  last line yielded with `complete: false` and the cursor left before it, a changed inode re-read from 0, and `full`
  ignoring the cursor (R8)
- [x] Make `readAppendedLines` read no further than the size `stat` saw, with a test in
  `agent/test/appended-lines.test.js` that appends to the file during a read. Without it, a file that grows during a
  read can leave the cursor inside a line, and the byte offsets of a later read can then differ from those of a full
  read (R2, R8). Commit it as `feature-0001 Read no further than the file's size at the start`
- [x] In `agent/test/helpers.js`, set `sources.junie` in `scratch()` to `{ enabled: true, root: <scratch>/junie,
  billing: "free" }`, so that no CLI test reads the real `~/.junie`, and add `junieSession(root, { id, events,
  summary, index })`, which writes `<root>/<id>/events.jsonl` from a list of lines, `summary.json` when given, and
  appends to `<root>/index.jsonl` when given, plus `responseLine({ taskId, agent, modelUsage })` that builds one
  response line in Junie's shape (R14)
- [x] Write `agent/test/junie.test.js` with these tests, which fail until the reader exists:
    - a response line with two `modelUsage` entries gives two events with `harness` `junie`, `session_id` the
      directory name, and `message_id` `<offset>:0` and `<offset>:1`, where `<offset>` is the line's byte offset (R1,
      R2)
    - the token mapping, with `reasoning_tokens` and `cache_write_1h_tokens` 0, and a counter missing from an entry
      counted as 0 (R3)
    - `providerFromModel`: `claude-` to `anthropic`, `gpt-`, `o1`, `o3` and `o4-mini` to `openai`, `gemini-` to
      `google`, and `glm-5` and null to null; `model` is the entry's own name (R4)
    - with the bundled `pricing-overrides.json` and a table holding `openai/gpt-4.1` and `openai/gpt-4.1-mini`,
      `gpt-4.1-2025-04-14` and `gpt-4.1-mini-2025-04-14` price at those rates with `priced_by` `override` (R4)
    - `junieTs`: a desktop session at UTC+1 (`session-261203-170829-x`, `createdAt` 2026-12-03T16:08:29Z) gives a task
      `task-261203-171500-y` the `ts` 2026-12-03T16:15:00Z; a summer-time session at UTC+2 likewise; a sandbox
      session at offset 0; an offset 7 minutes off a quarter hour rounds to it; a task id or a session id that does
      not parse gives `createdAt`; a result more than a minute before `createdAt` gives `createdAt`, and one exactly
      a minute before does not (R5)
    - the same session read twice, in full and incrementally, gives identical events, `ts` included, and a run with
      `TZ` set to another zone gives the same `ts` (R2, R5)
    - `project` is `projectDir` resolved to its repository root, and the raw `projectDir` with `detectRoot` off;
      `git_branch` is null; a session without `summary.json` takes `createdAt` and `projectDir` from `index.jsonl`,
      and `summary.json` wins where both are there (R6)
    - `agent` is the agent's name, and `is_sidechain` is false for `MainAgent` and true for `CustomAgent` (R7)
    - a second run yields only the lines appended since the first; an unterminated last line is yielded on the run
      after it is completed, with the key it would have had; a session reached through a symlinked directory as well
      as directly is read once and keeps its cursor under the direct path; the first run reads every session on disk
      (R8)
    - a session directory without `events.jsonl`, one whose `events.jsonl` has only setup lines, a line that is not
      JSON, and a response line without `modelUsage` give no events and no error; a session with response events and
      no `createdAt` anywhere gives no events and no error (R9)
    - `enabled: false` reads neither the device's sessions nor a home's, and `billing` set on the source is the
      billing of a home's events after `runSync`, through the CLI with `--no-ship` (R10)
    - a home's sessions are read under `.junie/sessions` and filed under the home's `project`; an `events.jsonl`,
      `summary.json` or `index.jsonl` that is a symlink out of the home is not read; a home whose `.junie` links out
      of it gives nothing; an event beyond the bounds of `wellFormed` is dropped and the rest of the session kept; an
      unreadable `events.jsonl` is skipped and the other sessions read; a home that is also reached through a second
      entry is read once (R11)
    - the test file sets no `HOME` of its own and reads nothing outside its temporary directories, so it passes with
      `HOME` empty (R14)
- [x] Add to `agent/test/homes.test.js` that `inputsFor("junie", config)` gives the configured root, then
  `<home>/.junie/sessions` per home (R10, R11)
- [x] Commit the tests above (commit point 2)
- [x] Add `junie` to `LAYOUT` and `OWN_DEFAULT` in `agent/src/homes.js`, `sources.junie` to the defaults in
  `agent/src/config.js`, and the `junie` source to `agent/config.example.json`, with `.junie/sessions` named in the
  `//homes` text (R10, R11)
- [x] Write `agent/src/sources/junie.js`, with a header comment on the format and the decisions of the spec it
  implements:
    - `providerFromModel(model)` (R4)
    - `junieTs({ taskId, sessionId, createdAt })`, returning an ISO string (R5)
    - `listSessions(root)`: the directories named `session-*` directly under `root` that hold an `events.jsonl`,
      followed when a symlink, each `events.jsonl` once by real path, keeping a path reached without a symlink, in
      readdir order; a missing root is empty and an unreadable directory skipped, as `listTranscripts` does. Returns
      `{ sessionId, dir, eventsPath }` (R8, R9)
    - `readIndex(root, home)` and `sessionMeta(session, index, home)`: `createdAt` (a finite number) and `projectDir`
      (a string) from `summary.json`, else from the index entry, each file read only when `fileInHome` accepts it in a
      home and a file that does not parse treated as absent (R6, R11)
    - `parseResponseLine(line, { sessionId, offset, createdAt, projectDir })`: null for a line that is not a response
      event, otherwise one event per `modelUsage` entry with the fields of R1 to R7. It never throws, like
      `parseRecord` (R1 to R7, R9)
    - `extractJunie({ store, config, full })`: for each input of `inputsFor("junie", config)`, each session, the
      complete lines of `readAppendedLines`; the device's own events get `projectRootOf(projectDir)` unless
      `detectRoot` is off, a home's events the home's `project` and pass `wellFormed`, and a home's file that cannot
      be read is skipped without stopping the sync, its cursor left unstored (R6, R8, R11)
    - `summarizeHomeSession(session, meta)` (`countHomeEvents` before the reviews): the events a home's file gives read
      in
      full, rejecting when it cannot be
      read, for `doctor` (R11, R12)
- [x] Add `junie: extractJunie` to `SOURCES` in `agent/src/sync.js` (R10)
- [x] Add to `agent/pricing-overrides.json` `openai/gpt-4.1-2025-04-14` with `input` 2, `output` 8, `cache_read` 0.5,
  and `openai/gpt-4.1-mini-2025-04-14` with `input` 0.4, `output` 1.6, `cache_read` 0.1, the table's rates of the
  undated names, each with no `cache_write` as the table has none, and a `//` comment saying they are the dated
  snapshots Junie reports and the table lacks (R4)
- [x] Run `npm test` in `agent/`: everything passes (R14)
- [x] Commit the source (commit point 3)
- [x] Add to `agent/test/doctor.test.js`, failing until the check exists:
    - `CHECK_NAMES` holds 23 checks, with `junie sessions` directly after `opencode reconciliation`
    - `junie sessions` is null when the source is disabled, fails with "path not found" when the root is missing, and
      passes on a session whose main agent and a subagent each reconcile with `summary.json`, its detail giving the
      number of sessions and response events
    - it fails and names the session when one counter of one model of the main agent differs, and when a subagent's
      differ; it does not fail on a session with usage and no `summary.json`, which is counted in the detail, nor on
      one without `createdAt`, also counted; it fails and names the session when `summary.json` has usage and
      `events.jsonl` has no response event
    - `extra homes` gives the Junie event count of a home, and fails naming the file when a home's `events.jsonl` is
      not a file inside its home or cannot be read
    - `models priced` includes the Junie models with `providerFromModel`'s provider, and passes on the two dated
      names with the bundled overrides
  (R4, R11, R12)
- [x] Commit the doctor tests (commit point 4)
- [x] In `agent/src/doctor.js`, add `jnEnabled` and `jnRoot` to the context, and `reconcileSessions(root)` to
  `junie.js`, which reads every session from `listSessions` in full with `parseResponseLine` and returns the number of
  sessions, of response events, of sessions with usage and no summary, of sessions without `createdAt`, and the
  mismatches, each naming the session: the response events summed per model for agents of kind `MainAgent` against
  `mainAgent.modelUsage`, and per subagent name and model against the `subagents` entries of that name, on the four
  counters, with a session whose summary has usage and whose file has no response event a mismatch too. Register
  `junie sessions` after `opencode reconciliation`, failing on any mismatch and naming the first (R12)
- [x] Extend `checkExtraHomes` with the Junie sessions of each home when the source is enabled: list them with
  `listSessions`, name a file that is not inside its home, count events with `countHomeEvents`, name a file that
  cannot be read, and add `<n> junie events` to the home's line (R11, R12)
- [x] Add the models of the device's own Junie sessions, with `providerFromModel`, to `checkModelsPriced`, reading
  them in the same pass as the reconciliation, memoised on the context as `ccScan` is (R4, R12)
- [x] Run `npm test` in `agent/`: everything passes
- [x] Commit the doctor change (commit point 5)
- [x] Update `README.md` (R13):
    - the opening paragraph and the diagram name Junie and `~/.junie/sessions`
    - a section on the Junie source: where it reads (`events.jsonl` per session, `summary.json` and `index.jsonl` for
      the creation time and project), the key (session directory, byte offset and entry index), the token mapping,
      the timestamp rule and its precision (the start of the task, an hour off after a change of daylight saving time
      within a session), the provider rule and the two dated names in the overrides, `git_branch` null, and that
      Junie's own cost is not stored
    - under "Extra homes": `.junie/sessions` is read too, and a Junie home holds the login in
      `secure_credentials.json`, so a copy of one is kept private
    - under "doctor checks": `junie sessions`, the Junie count of `extra homes`, and that `models priced` reads Junie
      too
    - under "Data model": what `message_id` is for Junie
- [x] Run `npx agentrite wrap README.md` and commit (commit point 6)

Tasks added from the review of 3291fb7, for the findings accepted by the definition of the orchestrator:

- [x] Keep one mapping of Junie's counters for the parser and the reconciliation, and give the reading of one session
  a function of its own, changing no behavior (`C1`, `C2`)
- [x] Rename the one-character variables and replace the em dashes and long lines the unit added (`C3`, `C4`)
- [x] Add the tests of the fixes below, failing (commit point)
- [x] One resume point per file across sessions roots: the first input to reach a file reads it (`S1`)
- [x] Split lines on the newline byte alone and count the bytes read, in `appended-lines.js`, and count a Claude Code
  home's events through that reader (`S2`)
- [x] Take a response only with an agent that has a name and a kind, and an entry only when it is an object with a
  model name (`S3`)
- [x] Count and reconcile the responses of a session without a creation time (`S4`)
- [x] `listSessions` lists a session directory without `events.jsonl` too, so that the reconciliation holds its
  summary against no responses (`S5`)
- [x] `models priced` reads the Junie sessions of the extra homes as well, and the README says so (`S6`)
- [x] Store a Claude Code file's cursor after its events are handed out, as before the extraction (`P1`)

Tasks added after the correction of the spec in 05b3c26. They replace what the tasks above say of `junieTs`, of the
timestamp rule and of reconciling a session without a creation time:

- [x] Change the tests to the corrected requirements 5 and 12, failing (commit point)
- [x] Take `ts` from the response line's `timestampMs`, drop a response line without a finite one, and remove
  `junieTs` (R5)
- [x] Count a session that is left unread in `doctor` without comparing it with its summary (R9, R12)
- [x] Describe both in the README (R13)
- [x] Repeat the verification on a copy of a Junie home (R14)

Tasks added from the review of a03f4eb, for the findings accepted by the definition of the orchestrator:

- [x] Add the tests of the four findings, failing (commit point)
- [x] Tell files apart by device and inode instead of by resolved path, so that hard links have one resume point
  (`S1`)
- [x] Have `doctor` see a response line without a time apart from no response: it fails a session with a summary
  also when the totals agree, and such a line still makes a session without a creation time one left unread (`S8`)
- [x] Read the transcripts of the dedupe check with the shared line reader (`C5`)
- [x] Summarize a home's Junie sessions to a count and the model names while reading, once for both checks that
  use them (`C6`)
- [ ] Repeat the suites and the verification on a copy of a Junie home (R14)

## Verification

- [x] `npm test` in `agent/` passes, also run as `HOME=$(mktemp -d) npm test` (R14)
- [x] Copy a real Junie home (`~/.junie` of the sandbox the implementer runs in, holding at least one session with
  usage) to a temporary directory, run `harness-usage sync --no-ship` with `HARNESS_USAGE_CONFIG` pointing at a config
  whose `sources.junie.root` is the copy's `sessions` and the other sources disabled, and `HARNESS_USAGE_DATA_DIR` at a
  temporary directory; then `harness-usage doctor --only "junie sessions"` against the same config passes, and the
  events stored, summed per session and model, equal the session's `summary.json` totals. Record the counts in
  `record.md`. The live installation and its data are not touched (R14)
- [x] A second `sync --no-ship` on the same copy records nothing new (R2, R8)

## Commit Points

- [x] `feature-0001 Extract the incremental line reader from the Claude Code source`: the refactoring and its unit
  tests, every test passing
- [x] `feature-0001 Add the tests of the Junie source`: helpers, `junie.test.js` and `homes.test.js`, the new tests
  failing
- [x] `feature-0001 Read Junie sessions`: the source, its configuration and the overrides
- [x] `feature-0001 Add the tests of the Junie doctor check`: the doctor tests, the new ones failing
- [x] `feature-0001 Reconcile Junie sessions in doctor`: the doctor change
- [x] `feature-0001 Describe the Junie source in the README`
- [x] `feature-0001 Record the verification on a copy of a Junie home`: the counts in `record.md`
