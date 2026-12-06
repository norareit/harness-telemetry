# Read Antigravity CLI usage

## Context

The agent reads Claude Code and OpenCode. The maintainer is adding Antigravity CLI (`agy`), Google's coding agent, to
AgentRite, to use a Gemini subscription later. Its token stream belongs in the same ledger, so that the switching
decision the project exists for covers it.

What is known comes from `agy` 1.5.23 on the desktop client, with a single conversation of two generations. No
sandbox home has Antigravity data yet. Unlike the other harnesses, Antigravity keeps usage in protobuf messages whose
schema is not published. The spec is drafted from that and is refined once the maintainer has used Antigravity a few
times, on the host and in the sandbox; see "Open before approval".

### What Antigravity stores

Under `~/.gemini/antigravity-cli/`:

* `conversations/<conversation id>.db`, one SQLite database per conversation. Its table `gen_metadata(idx, data,
  size)` has one row per generation, `data` a protobuf message. Its table `steps(idx, ..., metadata, ...)` has one
  row per step, `metadata` a protobuf message whose field 1 holds a timestamp, with the step's creation time in
  seconds since the epoch in that timestamp's field 1
* `conversation_summaries.db`, table `conversation_summaries(conversation_id, title, step_count,
  last_modified_time, workspace_uris, ...)`, with `workspace_uris` a JSON array of `file://` URIs

In a `gen_metadata` row that holds a model call, field 1 is a message whose field 4 is `ModelUsageStats` and whose
field 19 is the model's name (`gemini-4-hydrogen`). The other row seen holds field 3 instead and no usage.
`ModelUsageStats`' field numbers were read from the message descriptors compiled into the `agy` binary: 1 model
(an enum), 2 `input_tokens`, 3 `output_tokens`, 4 `cache_write_tokens`, 5 `cache_read_tokens`, 6 `api_provider`
(an enum), 7 `message_id`, 9 `thinking_output_tokens`, 10 `response_output_tokens`, 11 `response_id`, and further
detail fields. In the one usage seen, `output_tokens` 44 is `thinking_output_tokens` 29 plus
`response_output_tokens` 15, `input_tokens` is 13,677, both cache counts and both ids are absent.

`conversation_summaries.db` is written through a write-ahead log: its `-wal` file changes with every conversation,
while the `.db` file's modification time can stay days older. No file under `antigravity-cli` holds a login by its
name, and where `agy` keeps its login is not known. The one conversation seen is from 2026-12-03, so nothing is
known of how long Antigravity keeps conversations.

## Requirements

1. Every `gen_metadata` row whose `data` holds `ModelUsageStats` is recorded as one event with `harness`
   `antigravity`.
2. `session_id` is the conversation id, the database's file name without `.db`. `message_id` is derived from the
   row's `idx`, so that reading the database again records nothing new.
3. Tokens map as `cache_read_tokens` from `cache_read_tokens`, `cache_write_5m_tokens` from `cache_write_tokens`,
   `input_tokens` from `input_tokens` minus `cache_read_tokens`, not below 0, `reasoning_tokens` from
   `thinking_output_tokens`, and `output_tokens` from `output_tokens` minus `thinking_output_tokens`, not below 0.
   `cache_write_1h_tokens` is 0. A field absent from the message counts as 0, since protobuf omits a field whose
   value is 0.
4. `model` is the model name in the row (field 19 of field 1). `provider` is derived from the model name by the rule
   the Junie unit defines: `google` for `gemini-`, `anthropic` for `claude-`, `openai` for `gpt-` and the `o` series,
   and null otherwise.
5. `ts` is the creation time of the step the generation belongs to. When no step can be matched, it is the creation
   time of the conversation's first step. A generation in a conversation without a step time gives no event, and
   the `doctor` check fails and names the conversation. A re-read gives the same `ts`.
6. `project` is the path of the conversation's first `file://` workspace URI, percent-decoded, resolved to its
   repository root like the other harnesses' working directories, and null when there is none. `git_branch` is
   null, and so is `agent`. `is_sidechain` is false.
7. Every database is opened read-only, and a running `agy` is not disturbed by a sync.
8. A run re-reads a conversation when its `last_modified_time` in `conversation_summaries.db`, read with the
   write-ahead log, is later than at the previous run, or when the conversation is not in that database. The first
   sync after the change reads every conversation already on disk. A database has one watermark however many paths
   reach it.
9. The protobuf is decoded by the agent's own code, with no new dependency. A `data` blob that does not decode, or
   decodes without usage, gives no event and no error.
10. Antigravity is a source in the configuration like the others, with `enabled`, the `antigravity-cli` directory,
    and `billing` defaulting to `free`. `enabled` and `billing` apply to the extra homes too.
11. Extra homes are read for Antigravity too, under `.gemini/antigravity-cli`, with the rules every home has: the
    content is untrusted, a file is read only when its real path lies in the home and it is a regular file, a record
    without the expected shape is dropped before it is keyed, and an unreadable file is skipped without stopping the
    sync. A home's events are filed under that home's `project`, and a directory reached twice is read once.
12. `doctor` has a check for Antigravity that lists the conversations with the same function as the reader, reports
    the number of conversations, generations and events, and fails when a generation row holds a model call (field
    1) without usage or without a model name, naming the conversation. That is the sign of a changed format. The
    "extra homes" check counts Antigravity events per home.
13. The README describes the Antigravity source: where it reads, that it depends on an unpublished format and how
    `doctor` shows a change in it, the key, the token mapping, the timestamp rule, and what is known of where `agy`
    keeps its login.
14. A row read again with other usage than the stored event replaces that event, so that the ledger holds a
    generation's usage as the database last gave it.
15. The reader is covered by unit tests on databases built by the tests, with protobuf blobs the tests encode, that
    touch no real home and pass with an empty `HOME`. Before the change is put to use, a sync of a copy of a real
    Antigravity home gives the generations the `doctor` check counts.

## Decisions

* **Decode the wire format by hand.** The agent depends only on `pg`, and a protobuf library would need the `.proto`
  files, which are not published. The usage needs only varints and length-delimited fields, a few dozen lines. The
  field numbers come from the descriptors in the `agy` binary, recorded above, so a later reader can check them
  against a newer release.
* **The key is the row's `idx`.** `response_id` and `message_id` were absent in the one usage seen, and `idx` is the
  table's primary key.
* **Accept the risk of an unpublished format.** Google can change the messages with any release. The alternative,
  not reading Antigravity, loses its usage entirely; the `doctor` check (requirement 12) turns a silent change into
  a failing check.
* **Cache reads are taken out of `input_tokens`** on the assumption that Antigravity reports them as Gemini's API
  does, as part of the prompt count. It is not verified, because the one usage seen had no cache; the floor at 0
  keeps a wrong assumption from producing a negative count.
* **Cache writes count as 5-minute writes**, as for OpenCode: Antigravity reports no TTL.
* **Provider from the model name**, with the Junie unit's rule, rather than from the `api_provider` enum, whose values
  are not known. Whichever of the two units is built second shares the rule rather than repeating it.
* **Re-read per conversation.** A conversation is a small database, and the upsert is idempotent, so re-reading a
  changed conversation in full is simpler than a watermark per table.
* **The watermark is `last_modified_time`, not a file's time.** The `.db` file's modification time lags its
  write-ahead log by days, so a watermark on it misses changes. The summaries are read with the log, as SQLite does
  when the database is opened read-only, and give one time per conversation.
* **The fallback time is the first step's.** `last_modified_time` was the fallback first, and was rejected: it
  changes with every turn, so an event without a matched step would get a new `ts` on every re-read and be
  reported as changed. A step's creation time does not change.
* **The key holds no home.** A conversation copied into two homes gives the same keys, so its events are stored once,
  under the project of the home read last. That is how Claude Code and OpenCode events behave.
* **A generation with usage at 0 is recorded.** It costs $0, and `doctor` does not report it as unpriced
  (history-024). None was seen.

## Non-goals

* The Antigravity desktop IDE, which keeps its data elsewhere
* Gemini CLI, a different tool
* The step contents, tool calls and conversation titles
* Pricing at the rates of a Gemini subscription

## Open before approval

To be settled from conversations the maintainer runs, and folded into the requirements above before the spec is
approved:

1. How a generation is matched to its step: by order, by an index in the blob, or otherwise. Two generations and four
   steps are too few to tell
2. Whether `input_tokens` includes `cache_read_tokens`, from a conversation long enough to be cached
3. Whether `response_id` or `message_id` is set for other models or later releases, which would make a better key
4. That a sandbox home has the same layout, and what `workspace_uris` holds there
5. That a conversation with a non-Gemini model (the data holds a `used_non_gemini_model` flag) has the same layout
6. Whether a row of `gen_metadata` is written before its generation completes and updated after, which requirement
   14 covers but which decides whether a sync can store a partial usage for a while
7. Whether a request the provider rejects, and a context compaction, write a `gen_metadata` row with usage
8. Whether Antigravity runs subagents, and how their generations show, which decides `agent` and `is_sidechain`
9. Where `agy` keeps its login, and whether a copy of an Antigravity home holds it
10. Whether Antigravity deletes conversations after a time

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`:

1. Where the usage lives: "What Antigravity stores", requirements 10 to 12
2. What one event is: requirements 1 and 2, the decision on the key
3. Records that differ for one request: requirement 14 and open point 6
4. Identity: requirement 2, the decision that the key holds no home. The key comes from the database itself, so a
   re-read and a `backfill` give the same keys. A conversion of the format: requirement 12 shows it
5. Token mapping: requirement 3 and the decisions on cache reads and writes
6. Records that are not usage: requirements 1 and 9, the decision on usage at 0. Rejections and compaction: open
   point 7
7. Provider and model: requirement 4 and the decision on the provider. No cost of Antigravity's own was seen
8. Billing and price: requirement 10. Events are priced once at ingest from the table, and a model the table lacks
   is filled in `pricing-overrides.json`, as for the other sources
9. Timestamp: requirement 5 and the decision on the fallback time
10. Project: requirement 6, by the rule the other sources use, which covers a missing directory and a worktree. In a
    sandbox: open point 4
11. Agent and sidechain: requirement 6 and open point 8
12. Incremental reading: requirement 8 and the decision on the watermark
13. Retention: "What Antigravity stores" and open point 10
14. Versions of the format: requirement 12, the decision to accept the risk of an unpublished format
15. Reading while the harness writes: requirement 7
16. Extra homes and untrusted input: requirement 11
17. Credentials in the data: requirement 13 and open point 9
18. `doctor`: requirement 12
19. Configuration: requirement 10
20. Tests and verification: requirement 15. No regression test applies, as the unit fixes nothing
21. README: requirement 13

## Beyond the request

1. Use the descriptors in the `agy` binary to decode instead of fixed field numbers. Cost: a descriptor parser and a
   dependency on the binary's location. Without it, a renumbering in a new release fails the `doctor` check and is
   fixed by hand.
