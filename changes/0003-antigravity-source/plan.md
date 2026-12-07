# Read Antigravity CLI usage

## Approach

A fifth source, `agent/src/sources/antigravity.js`, sits beside the others and plugs into the pipeline as Junie and
Codex did in units 0001 and 0002: `sync.js` iterates it, `homes.js` gives it its layout, `config.js` its defaults, and
`doctor.js` imports its listing and reading functions rather than re-implementing them. The harness name is
`antigravity`, and the source's entry under `sources` is `antigravity`, with `enabled`, `root`
(`~/.gemini/antigravity-cli`) and `billing` (`free`) (R10).

**Protobuf.** A new module, `agent/src/sources/protobuf.js`, decodes the wire format by hand, with no dependency (R9).
`decodeFields(bytes)` turns a buffer into a map from field number to the list of its values, in order: a varint
(wire type 0) as a number, a length-delimited field (wire type 2) as a `Buffer` view, and fixed64 and fixed32 (wire
types 1 and 5) skipped by their width. It throws on a truncated varint or length, a varint above 64 bits or longer than
ten bytes,
a field number of 0 or above the format's highest, and the group wire types 3 and 4 and the unused 6 and 7. A varint
above `Number.MAX_SAFE_INTEGER`, such as a negative int, is kept and throws only in `varintOf`. Small
accessors take the last value of a field, as protobuf does for a singular field: `varintOf(fields, number)`,
`messageOf(fields, number)` (decoded) and `textOf(fields, number)` (UTF-8, decoded with a fatal `TextDecoder`, so
that invalid text throws). Each returns null for an absent field and throws for a value of the wrong wire type. The
readers catch what it throws, so a blob that does not decode gives no event and no error.

**What a row gives.** `parseGeneration(data)` reads one `gen_metadata.data` blob:

* it does not decode, or field 1 is absent: not a model call
* field 1 decodes as a message: a model call. Field 1 is taken as the mark of a model call, and not field 4, so that a
  release that moves `ModelUsageStats` elsewhere still shows as model calls without token counters (R12)
* a model call holds token counters when field 4 of field 1 is a message holding at least one of its fields 2, 3, 4, 5,
  9 and 10. Without one, it gives no event (R1)
* with counters, the event takes `response_id` (field 11) as `message_id`, the model name from field 19 of field 1,
  the token mapping of R3 with an absent field as 0 and `output_tokens` as `output_tokens - thinking_output_tokens`
  floored at 0, and the provider from the model name (R2 to R4)
* `last_step_index` is the value of the entry of field 20 whose key (field 1) is `last_step_index`. The descriptors in
  `agy` 1.5.23 declare field 20 as the map `custom_metadata`, with a string key and a string value, so the value is
  the decimal text of the index. A value that is not a non-negative decimal integer counts as absent (R5)

**Steps.** A step's creation time is field 1 of field 1 of `steps.metadata`, in seconds, so `ts` is that times 1000,
as an ISO string. The step of a row is the row of `steps` whose `idx` equals its `last_step_index`. When the row has
none, or no step has that `idx`, or that step's metadata gives no time, `ts` is the time of the step with the lowest
`idx`. When that step gives no time either, the row gives no event (R5). The times are read from the database on
every read, so a re-read gives the same `ts`.

**One conversation.** `readConversation(dbPath, { conversationId, project })` opens a conversation database read-only,
checks that `gen_metadata` and `steps` are ordinary tables (not views, as `schemaOf` of the OpenCode source does), and
reads every row of both. A row whose `idx` is not an integer or whose `data` or `metadata` is not a blob is skipped,
in SQL with `typeof`, as the OpenCode reader skips a home's malformed rows. It returns the events, and the counts
`doctor` needs: rows with a model call, of those the rows without token counters, and the rows with token counters
and no model name, no `response_id` or no step time. A row with counters and no model name gives an event with `model`
and `provider` null (R1, R4), and one whose model name does not decode gives no event (R9). The function throws when the
database cannot be opened or lacks the tables. The
extractor and `doctor` both use it, so they judge a conversation alike (R12).

**Listing.** `listConversations(root)` lists `<root>/conversations/<id>.db`, files and symlinks to files, each once by
`fileIdentity`, keeping a path reached without a symlink by `keepUnlinked`, as `{ conversationId, path, realPath,
fileId }`. `conversationId` is the file name of the kept path without `.db`, and a name that is only `.db` is left
out. A missing `conversations` directory is empty (R2, R8).

**Summaries.** `readSummaries(root)` opens `<root>/conversation_summaries.db` read-only, which reads its write-ahead
log as SQLite does, and returns a map from `conversation_id` to `{ lastModified, project }`. `lastModified` is the
stored `last_modified_time` with its SQLite type, written as the JSON of `[typeof, value]`, because the column is
declared `datetime` and its storage format is not documented. `project` is the first entry of `workspace_uris`
(a JSON array) that is a `file://` URI, converted by `fileURLToPath`, which percent-decodes it, and null when there is
none or it does not convert. A missing or unreadable summaries database is an empty map, so every conversation is
then not in it (R6, R8).

**Watermark.** The watermark of a conversation is stored in `kv` under `watermark:antigravity:<fileId>`, the device
and inode of the database file, so that a database has one however many paths reach it, and `backfill` (`resetCursors`)
deletes it with the others. A run reads
a conversation when `full` is set, when it is not in the summaries, or when its `lastModified` differs from the stored
one. A difference rather than "later" is compared, since the format of the stored time is not known and a stored
value that is not a time cannot be ordered: a time that is later always differs, and a re-read is idempotent. The
summaries are read before the conversations, so a change written during the read moves the time past the stored one
and is read on the next run. The watermark is stored after the conversation's read has ended, inside the extraction
transaction of `sync.js`, and not for a conversation that is not in the summaries. The first sync after the change
has no watermark and reads every conversation on disk (R8). A row read again with other usage gives an event with
the same key, and `LocalStore.record` already replaces the stored payload and reports it as `changed`, so R14 needs
no code of its own, only the test that shows it.

**Inputs.** `extractAntigravity({ store, config, full })` reads each input of `inputsFor("antigravity", config)`, and
each conversation once across inputs (`firstPerFile`), with the summaries of the input that keeps it. The device's
own events get `projectRootOf(project)` unless `project.detectRoot` is false. A home's events go through
`homeEvents`, which drops what `wellFormed` refuses and files them under the home's `project`. In a home a
conversation is read only when `databaseInHome` accepts it, which checks the `-wal` and `-shm` files too, and the
summaries only when `databaseInHome` accepts them, else they count as absent. A conversation that cannot be read is
skipped without stopping the sync, its watermark not stored, in the device's own input as in a home, so that one
damaged database does not stop every source. `doctor`'s check names it (R7, R11).

**`doctor`.** A check `antigravity conversations`, after `codex sessions`, reads the device's own root with
`listConversations` and `readConversation` and reports the counts R12 names. It fails, naming the
conversation, on a row with token counters and no model name, no `response_id` or no step time, and on a conversation
it cannot read, and fails when the rows with a model call and no token counters outnumber those with counters over
all conversations. It is absent when the source is disabled and fails with "path not found" when the root is missing,
as the Junie and Codex checks do. `extra homes` adds `<n> antigravity events` per home, read as the extractor reads
it, and names a conversation it would skip (R11, R12). The count is of what each home holds, as for the other sources,
also where the sync attributes those events to an input it reads before that home.

**Provider.** The spec has the provider follow the Junie unit's rule, shared rather than repeated. `providerFromModel`
moves from `junie.js` into `agent/src/sources/model-vendor.js` in a refactoring commit of its own (R4).

**Running `agy`.** A read-only open does not lock a database in WAL mode against its writer. A test holds a write
transaction open on a conversation database through a second connection while the extractor reads it, and commits it
afterwards (R7).

Tests never read the real `~/.gemini`: `scratch()` gives the source a root of its own, and every Antigravity test
builds its databases under a temporary directory, with blobs encoded by the tests (R15).

## Files

- `agent/src/sources/model-vendor.js` (new): `providerFromModel`, moved from `junie.js`
- `agent/src/sources/junie.js`: imports `providerFromModel`, no change of behavior
- `agent/src/sources/protobuf.js` (new): `decodeFields`, `varintOf`, `messageOf`, `textOf`
- `agent/src/sources/antigravity.js` (new): `parseGeneration`, `listConversations`, `readSummaries`,
  `readConversation`, `extractAntigravity`, `summarizeHome`
- `agent/src/homes.js`: `antigravity` in `LAYOUT` (`.gemini/antigravity-cli`) and `OWN_DEFAULT`
  (`src.root || "~/.gemini/antigravity-cli"`)
- `agent/src/config.js`: `sources.antigravity` default `{ enabled: true, root: "~/.gemini/antigravity-cli", billing:
  "free" }`
- `agent/config.example.json`: the `antigravity` source, and `.gemini/antigravity-cli` in the `//homes` text
- `agent/src/sync.js`: `antigravity: extractAntigravity` in `SOURCES`
- `agent/src/record.js`: what `message_id` is for Antigravity, in the header comment
- `agent/src/doctor.js`: the `antigravity conversations` check, Antigravity in `extra homes`, `agEnabled` and
  `agRoot` on the context, and `providerFromModel` imported from `model-vendor.js`
- `agent/test/helpers.js`: `scratch()` gives the Antigravity source a root of its own; protobuf encoders and a
  builder of an Antigravity root
- `agent/test/protobuf.test.js` (new): the decoder
- `agent/test/antigravity.test.js` (new): the reader, the mapping, the watermark, homes
- `agent/test/doctor.test.js`: the new check, the extra homes count, the check count
- `agent/test/homes.test.js`: `inputsFor("antigravity", ...)`
- `README.md`: the Antigravity source

## Tasks

- [x] Move `PROVIDERS` and `providerFromModel` from `agent/src/sources/junie.js` into the new
  `agent/src/sources/model-vendor.js`. `junie.js` and `doctor.js` import it from there, and so does
  `agent/test/junie.test.js`, with no other change to a test. The tests pass.
  Commit it alone as `feature-0003 Share the vendor of a model between the sources that read it from the name` (R4)
- [x] In `agent/test/helpers.js`:
    - set `sources.antigravity` in `scratch()` to `{ enabled: true, root: <scratch>/antigravity, billing: "free" }`
      and return it as `antigravityRoot`, so that no CLI test reads the real `~/.gemini`
    - add protobuf encoders: `pbVarint(number, value)`, `pbBytes(number, bufferOrString)`, `pbMessage(...fields)`
      (the concatenation, as a `Buffer`), and `pbFixed64(number)` and `pbFixed32(number)` for the skipping tests
    - add `agyUsage(over)`, the `ModelUsageStats` of a generation as an object of its counters (`input_tokens`,
      `output_tokens`, `cache_write_tokens`, `cache_read_tokens`, `thinking_output_tokens`,
      `response_output_tokens`), and `agyGeneration({ usage, model, responseId, lastStepIndex, extra })`, which
      encodes field 1 with the usage in field 4 (field numbers 2, 3, 4, 5, 9, 10, the model enum in 1 and
      `message_id` 7 equal to `response_id` 11), the model name in 19 and `last_step_index` as a `custom_metadata`
      entry of field 20 (key and value as text), leaving out each part given as null
    - add `agyStep(seconds)`, the `steps.metadata` blob with the time in field 1 of field 1
    - add `antigravityRoot(root, { conversations, summaries })`, which writes
      `<root>/conversations/<id>.db` with `gen_metadata(idx, data, size)` and `steps(idx, metadata)` from
      `{ id, steps: [{ idx, seconds | metadata }], generations: [blob] }`, and, when `summaries` is given,
      `<root>/conversation_summaries.db` with `conversation_summaries(conversation_id, title, step_count,
      last_modified_time, workspace_uris)` from `[{ id, lastModified, workspaceUris }]`
  (R15)
- [x] Write `agent/test/protobuf.test.js`, failing until the decoder exists: varints of one and of several bytes, a
  length-delimited field, a nested message, a repeated field whose last value the accessors take, fixed64 and fixed32
  fields skipped, absent fields as null; and a throw on a truncated varint, a length past the end, a varint above
  `Number.MAX_SAFE_INTEGER` that is read, field number 0, wire types 3, 4, 6 and 7, text that is not UTF-8, and a varint
  field read
  as a message (R9)
- [x] Write `agent/test/antigravity.test.js` with these tests, which fail until the reader exists:
    - a conversation with three generations with usage gives three events with `harness` `antigravity`,
      `session_id` the database's name without `.db` and `message_id` the `response_id`; a generation whose field 4
      holds none of the counters, one without field 4, and a `data` without field 1 give no event and no error (R1,
      R2)
    - a generation with counters and no `response_id` gives no event, and the others are recorded (R2)
    - the token mapping on `input_tokens` 3511, `cache_read_tokens` 83321, `cache_write_tokens` 40,
      `output_tokens` 900, `thinking_output_tokens` 700, `response_output_tokens` 200: `input_tokens` 3511,
      `cache_read_tokens` 83321, `cache_write_5m_tokens` 40, `cache_write_1h_tokens` 0, `reasoning_tokens` 700,
      `output_tokens` 200; `output_tokens` 0 where thinking exceeds output; an absent counter as 0; a generation whose
      counters are all present and 0 is recorded (R3)
    - `model` is field 19 of field 1, `provider` `google` for `gemini-4-hydrogen`, `anthropic` for a `claude-` name
      and null for another name; a generation with counters and no model name is recorded with both null (R4)
    - `ts` is the time of the step `last_step_index` names; with no `last_step_index`, with one that is not a decimal
      integer, with one naming no step, and with one naming a step without a time, it is the time of the step with
      the lowest `idx`; a conversation whose lowest step has no time, and one without steps, give no event for such a
      row; a second read gives identical events (R5)
    - `project` is the first `file://` URI of `workspace_uris`, percent-decoded (`file:///work/my%20repo`), resolved
      to its repository root, and the decoded path with `detectRoot` off; null without such a URI and for a
      conversation not in the summaries; `git_branch` and `agent` are null and `is_sidechain` false (R6)
    - the extractor reads a conversation while a second connection holds a write transaction open on it in WAL mode,
      and that connection commits afterwards; the conversation's files are unchanged in content by the read (R7)
    - the watermark: a second run reads nothing when no `last_modified_time` changed; a conversation whose time
      changed is read again in full; one not in the summaries, or without a summaries database, is read on every run;
      the first run reads every conversation already on disk; `full` reads every one; a conversation reached through a
      symlink in `conversations` as well as directly is read once, under the direct path, and keeps one watermark
      key, that of its file (R8)
    - a blob that does not decode (truncated, a wire type 3) gives no event and no error, and the other rows of the
      conversation are recorded (R9)
    - `enabled: false` reads neither the device's conversations nor a home's, and `billing` set on the source is the
      billing of a home's events after `runSync` through the CLI with `--no-ship` (R10)
    - a home's conversations are read under `.gemini/antigravity-cli` and filed under the home's `project`; a
      conversation database that is a symlink out of the home, or whose `-wal` is one, is not read; a summaries
      database that is a symlink out of the home counts as absent; a row with an `idx` that is text or a `data` that
      is text is skipped; an event beyond the bounds of `wellFormed` (a counter above 1e9) is dropped and the rest
      kept; a file in `conversations` that is not a database is skipped and the others read, its watermark not
      stored; a home reached through two entries is read once (R11)
    - a damaged conversation database of the device's own root is skipped and the others read (R11)
    - a conversation copied into two homes gives the same keys, stored once (R11)
    - through the CLI: a sync, then a change of a generation's usage with a later `last_modified_time`, then a sync,
      leaves the event with the new usage, reported as `changed`; a sync after `backfill` gives the same events (R8,
      R14)
    - the test file sets no `HOME` of its own and reads nothing outside its temporary directories, so it passes with
      `HOME` empty (R15)
    - a time only in the write-ahead log of the summaries is read (R8)
    - a database of a home whose tables are views is not read, nor one reached by a link inside the home whose own
      `-wal` leads out of it (R11)
    - a file named `.db` and a missing root give nothing (R2, R8)
- [x] Add to `agent/test/homes.test.js` that `inputsFor("antigravity", config)` gives the configured root, then
  `<home>/.gemini/antigravity-cli` per home (R10, R11)
- [x] Run `npm test` in `agent/`: only the tests added above fail. Commit them (commit point 2)
- [x] Write `agent/src/sources/protobuf.js` as the Approach gives it, with a header comment on what it decodes and why
  by hand (R9)
- [x] Add `antigravity` to `LAYOUT` and `OWN_DEFAULT` in `agent/src/homes.js`, `sources.antigravity` to the defaults
  in `agent/src/config.js`, and the `antigravity` source to `agent/config.example.json` with an `//enabled` note as
  Junie's has, and `.gemini/antigravity-cli` named in the `//homes` text (R10, R11)
- [x] Write `agent/src/sources/antigravity.js`, with a header comment on the format, the field numbers and where they
  were read, and the decisions of the spec it implements:
    - `parseGeneration(data)`: `{ modelCall, counters, event, lastStepIndex, problems }` for one blob as the Approach
      gives it, where `event` lacks `session_id`, `ts` and `project`, which the conversation supplies, and
      `problems` names a missing model name or `response_id`. Never throws (R1 to R4, R9)
    - `stepTimeOf(metadata)`: the creation time in milliseconds, or null when the blob does not decode or holds no
      time (R5)
    - `listConversations(root)`, `readSummaries(root)` and `readConversation(dbPath, { conversationId, project })` as
      the Approach gives them (R2, R5, R6, R8, R12)
    - `extractAntigravity({ store, config, full })` with the watermark and the inputs of the Approach (R6 to R8,
      R11)
    - `summarizeHome(home)`: per home, the events of every conversation `databaseInHome` accepts, read in full as the
      extractor reads it, counted after `wellFormed`, and the conversations it would skip with the reason. For `doctor`
      (R11, R12)
- [x] Add `antigravity: extractAntigravity` to `SOURCES` in `agent/src/sync.js` after `codex`, and say what
  `session_id` and `message_id` are for Antigravity in the header comment of `agent/src/record.js` (R1, R2, R10)
- [x] Run `npm test` in `agent/`: everything passes. Commit the source (commit point 3)
- [x] Add to `agent/test/doctor.test.js`, failing until the check exists:
    - `CHECK_NAMES` holds 25 checks, with `antigravity conversations` directly after `codex sessions`
    - `antigravity conversations` is null when the source is disabled, fails with "path not found" when the root is
      missing, and passes on two conversations with usage, its detail giving the number of conversations, of rows
      with a model call, of events and of rows with a model call and no token counters
    - it fails and names the conversation for a row with token counters and no model name, one with no
      `response_id`, one with no step time, and a conversation database it cannot read
    - it passes with one row with a model call and no counters beside two with counters, and fails with three such
      rows beside two with counters, counted over two conversations
    - `extra homes` gives the Antigravity event count of a home, and fails naming the database when a home's
      conversation is not a file inside its home or cannot be read
  (R12)
- [x] Run `npm test` in `agent/`: only the tests added above fail. Commit them (commit point 4)
- [x] In `agent/src/doctor.js`, extract the two messages on a home's skipped file, `not a file inside its home` and
  `cannot read`, so that the Antigravity count words them as the other sources do. Commit the refactoring alone, as
  `feature-0003 Share the wording of a home's skipped file`
- [x] In `agent/src/doctor.js`, add `agEnabled` and `agRoot` to the context, register
  `antigravity conversations` after `codex sessions` as the Approach gives it, and extend `checkExtraHomes` with the
  Antigravity count of each home from `summarizeHome`, its skipped conversations added
  to the problems. Update the header comment's list of shared functions (R11, R12)
- [x] Run `npm test` in `agent/`: everything passes. Commit the doctor change (commit point 5)
- [x] Update `README.md` (R13):
    - the opening paragraph, the diagram and the paragraph after it name Antigravity CLI and
      `~/.gemini/antigravity-cli/conversations/*.db`
    - a section "The Antigravity source" after the Codex one: where it reads (`conversations/<id>.db`, the
      `gen_metadata` and `steps` tables, `conversation_summaries.db`, `sources.antigravity.root`, `enabled` and
      `billing`), that the usage is in protobuf messages whose schema Google does not publish, decoded by the agent with
      the field numbers read from the `agy` 1.5.23 binary, and that `doctor`'s `antigravity conversations` fails when a
      release changes them; the key (the conversation id and the `response_id`, a row without one skipped and
      counted); the token mapping, with `input_tokens` excluding the cache reads, cache writes as 5-minute ones and the
      floor at 0; the timestamp rule (the step of `last_step_index`, else the first step, else no event); the project
      from `workspace_uris`, the provider from the model name, and `git_branch`, `agent` and `is_sidechain`; the
      re-read on a change of `last_modified_time`; the known limits of the spec; and that a sandbox home holds the
      login in `antigravity-cli/antigravity-oauth-token`, so a copy of one is kept private
    - under "Extra homes": `.gemini/antigravity-cli` is read too, with the login file
    - under "`doctor` checks": `antigravity conversations`, and the Antigravity count of `extra homes`
    - under "Data model": what `message_id` is for Antigravity
    - the `kv` row of the table under "Inspecting the local store": it holds a watermark per Antigravity conversation
- [x] Run `npx agentrite wrap README.md` and the Markdown files of the unit, and commit (commit point 6)

## Review of fa96acf

- [x] Add the regression tests of `S1`, `S2` and `S3` to `agent/test/antigravity.test.js` and
  `agent/test/protobuf.test.js`, see them fail, and commit them alone
- [x] `S1`: keep a conversation's watermark under the identity of its database file, device and inode, so that hard
  links share it, in place of its real path (R8)
- [x] `S2`: have `decodeFields` accept a varint above `Number.MAX_SAFE_INTEGER`, and `varintOf` throw on one that is
  read, so that a field the reader does not use cannot hide a model call (R1, R12)
- [x] `S3`: give no event for a row whose model name does not decode, and still count it as a row without a model
  name, so that `doctor` names it (R9, R12)
- [x] `P1`: say in the Approach that the count of `extra homes` is of what each home holds, as for the other sources,
  whatever the sync attributes to an input read before it
- [x] `C1`: bring the `kv` rows of the README within 120 characters and take the em dash out of the check's detail

## Review of b2d5da9

- [x] Add the regression tests of `S4` to `agent/test/antigravity.test.js` and `agent/test/protobuf.test.js`, see them
  fail, and commit them alone
- [x] `S4`: have `decodeFields` throw on a varint above 64 bits, and keep accepting one that takes all 64 (R9)

## Verification

- [x] `npm test` in `agent/` passes, also run as `HOME=$(mktemp -d) npm test` (R15)

## Commit Points

- [x] `feature-0003 Share the vendor of a model between the sources that read it from the name`: the refactoring,
  which changes no behavior
- [x] `feature-0003 Add the tests of the Antigravity source`: the helpers, the protobuf, reader and homes tests,
  failing only where they cover the new code
- [x] `feature-0003 Read Antigravity CLI usage`: the decoder, the source, its configuration and its place in the sync
- [x] `feature-0003 Add the tests of the Antigravity doctor check`: failing only where they cover the new check
- [x] `feature-0003 Check Antigravity conversations in doctor`: the check and the extra homes count
- [x] `feature-0003 Describe the Antigravity source`: the README
