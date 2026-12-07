# Read Antigravity CLI usage

## Context

The agent reads Claude Code and OpenCode. The maintainer is adding Antigravity CLI (`agy`), Google's coding agent, to
AgentRite, to use a Gemini subscription later. Its token stream belongs in the same ledger, so that the switching
decision the project exists for covers it.

The spec was first drafted from `agy` 1.5.23 on the desktop client, with a single conversation of two generations.
It was settled on 2026-12-07 from 8 conversations, 2 on the desktop client and 6 in AgentRite sandbox homes, with 101
generations that hold usage. Unlike the other harnesses, Antigravity keeps usage in protobuf messages whose schema is
not published. Every generation seen used `gemini-4-hydrogen`, and none ran a subagent: those two cases are left to
unit 0009, to be taken up once the maintainer has a Gemini subscription.

### What Antigravity stores

Under `~/.gemini/antigravity-cli/`:

* `conversations/<conversation id>.db`, one SQLite database per conversation. Its table `gen_metadata(idx, data,
  size)` has one row per generation, `data` a protobuf message. Its table `steps(idx, ..., metadata, ...)` has one
  row per step, `metadata` a protobuf message whose field 1 holds a timestamp, with the step's creation time in
  seconds since the epoch in that timestamp's field 1
* `conversation_summaries.db`, table `conversation_summaries(conversation_id, title, step_count,
  last_modified_time, workspace_uris, ...)`, with `workspace_uris` a JSON array of `file://` URIs

In a `gen_metadata` row that holds a model call, field 1 is a message whose field 4 is `ModelUsageStats` and whose
field 19 is the model's name (`gemini-4-hydrogen`). Field 1 also holds repeated entries in field 20, each a key in
its field 1 and a value in its field 2, among them `last_step_index`, the index of the step the generation belongs
to. `ModelUsageStats`' field numbers were read from the message descriptors compiled into the `agy` binary: 1 model
(an enum), 2 `input_tokens`, 3 `output_tokens`, 4 `cache_write_tokens`, 5 `cache_read_tokens`, 6 `api_provider`
(an enum), 7 `message_id`, 9 `thinking_output_tokens`, 10 `response_output_tokens`, 11 `response_id`, and further
detail fields.

What the 101 generations with usage show:

* `output_tokens` is `thinking_output_tokens` plus `response_output_tokens` in every one
* `input_tokens` does not include the cache reads. A generation without cache had 83,320 input tokens, and the next
  generation of that conversation had 3,511 input tokens and 83,321 cache reads. In 91 of the 92 generations with
  cache reads, the cache reads exceed the input tokens
* `cache_write_tokens` was absent in every one
* `response_id` and `message_id` are set and equal in every one, and no `response_id` repeats
* `last_step_index` is set in every one and names a step of the conversation

Four rows hold a model call without token counters and without a model name. One records a rejected request (a
transport error, `ResourceExhausted`); the others are the last generation of a conversation that was left
unfinished. No row was seen to gain usage later.

`conversation_summaries.db` is written through a write-ahead log: its `-wal` file changes with every conversation,
while the `.db` file's modification time can stay days older. A sandbox home has the same layout, with
`workspace_uris` holding `file:///work`, and holds the login in `antigravity-cli/antigravity-oauth-token`. On the
desktop client no file of the home holds the login. The oldest conversation is from 2026-12-03, so how long
Antigravity keeps conversations is not known.

## Requirements

1. Every `gen_metadata` row whose `ModelUsageStats` holds a token counter is recorded as one event with `harness`
   `antigravity`. A row without one gives no event and no error.
2. `session_id` is the conversation id, the database's file name without `.db`, and `message_id` is the row's
   `response_id`. A row with token counters and no `response_id` gives no event, and the `doctor` check counts it.
3. Tokens map as `input_tokens` from `input_tokens`, `cache_read_tokens` from `cache_read_tokens`,
   `cache_write_5m_tokens` from `cache_write_tokens`, `reasoning_tokens` from `thinking_output_tokens`, and
   `output_tokens` from `output_tokens` minus `thinking_output_tokens`, not below 0. `cache_write_1h_tokens` is 0. A
   field absent from the message counts as 0, since protobuf omits a field whose value is 0.
4. `model` is the model name in the row (field 19 of field 1). `provider` is derived from the model name by the rule
   the Junie unit defines: `google` for `gemini-`, `anthropic` for `claude-`, `openai` for `gpt-` and the `o` series,
   and null otherwise.
5. `ts` is the creation time of the step that the row's `last_step_index` names. When the row has no
   `last_step_index`, or the conversation has no such step, `ts` is the creation time of the conversation's first
   step. A row in a conversation without a step time gives no event, and the `doctor` check fails and names the
   conversation. A re-read gives the same `ts`.
6. `project` is the path of the conversation's first `file://` workspace URI, percent-decoded, resolved to its
   repository root like the other harnesses' working directories, and null when there is none. `git_branch` is
   null, and so is `agent`. `is_sidechain` is false.
7. Every database is opened read-only, and a running `agy` is not disturbed by a sync.
8. A run re-reads a conversation when its `last_modified_time` in `conversation_summaries.db`, read with the
   write-ahead log, is later than at the previous run, or when the conversation is not in that database. The first
   sync after the change reads every conversation already on disk. A database has one watermark however many paths
   reach it.
9. The protobuf is decoded by the agent's own code, with no new dependency. A `data` blob that does not decode gives
   no event and no error.
10. Antigravity is a source in the configuration like the others, with `enabled`, the `antigravity-cli` directory,
    and `billing` defaulting to `free`. `enabled` and `billing` apply to the extra homes too.
11. Extra homes are read for Antigravity too, under `.gemini/antigravity-cli`, with the rules every home has: the
    content is untrusted, a file is read only when its real path lies in the home and it is a regular file, a record
    without the expected shape is dropped before it is keyed, and an unreadable file is skipped without stopping the
    sync. A home's events are filed under that home's `project`, and a directory reached twice is read once.
12. `doctor` has a check for Antigravity that lists the conversations with the same function as the reader, and
    reports the number of conversations, of rows with a model call, of events, and of rows with a model call and no
    token counters. It fails, naming the conversation, when a row with token counters has no model name, no
    `response_id` or no step time. It also fails when the rows with a model call and no token counters outnumber
    those with token counters, over all conversations read. Both are how a change of the format would show. The
    "extra homes" check counts Antigravity events per home.
13. The README describes the Antigravity source: where it reads, that it depends on an unpublished format and how
    `doctor` shows a change in it, the key, the token mapping, the timestamp rule, and that a sandbox home holds the
    login in `antigravity-oauth-token`, so that a copy of one is kept private.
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
* **The key is the `response_id`.** It was set and unique in every generation with usage. The row's `idx` was the
  key first, when the one usage seen had no ids; it was rejected now that the ids are there, because the
  `response_id` is the provider's own id for the request, the same kind of key as Claude Code's request id and
  Codex's `response_id`.
* **Accept the risk of an unpublished format.** Google can change the messages with any release. The alternative,
  not reading Antigravity, loses its usage entirely; the `doctor` check (requirement 12) turns a silent change into
  a failing check.
* **`input_tokens` is taken as it is.** The draft took the cache reads out of it, on the assumption that Antigravity
  counts them inside the prompt as Gemini's API does. The data shows it does not, and the subtraction would have
  brought the input of almost every generation to 0.
* **Cache writes count as 5-minute writes**, as for OpenCode: Antigravity reports no TTL.
* **Provider from the model name**, with the Junie unit's rule, rather than from the `api_provider` enum, whose values
  are not known. Whichever of the two units is built second shares the rule rather than repeating it.
* **A model call without token counters gives no event.** The rows seen are a rejected request and generations left
  unfinished, and none holds a count to record. Counting them as events at 0 would add rows that say nothing, and
  they have no model name and no `response_id` to key them by. The `doctor` check counts them, so that a change of
  the format that empties every row still shows.
* **The step comes from `last_step_index`.** Every generation names its step there. Matching generations to steps by
  their order was the alternative, and is not needed.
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
* **A generation with every counter at 0 and a `response_id` is recorded.** It costs $0, and `doctor` does not report
  it as unpriced (history-024). None was seen.
* **Known limits.** These are not settled by the data, and the unit is approved without them:
    * Compaction. No conversation seen compacted its context. A compaction that writes a row with usage is recorded
      like any generation; one that writes none is not visible to any reader
    * Retention. Whether Antigravity deletes conversations is not known. A conversation deleted after a sync has read
      it loses nothing; one deleted before loses what the sync had not read, which with the five-minute timer
      happens only while the agent is stopped
    * Subagents and models other than Gemini, which unit 0009 takes up. Until then, a subagent's generations are
      recorded with `agent` null and `is_sidechain` false, and a row of another model that is laid out otherwise
      fails the `doctor` check

## Non-goals

* The Antigravity desktop IDE, which keeps its data elsewhere
* Gemini CLI, a different tool
* The step contents, tool calls and conversation titles
* Pricing at the rates of a Gemini subscription
* Subagents and models other than Gemini, which unit 0009 takes up

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`:

1. Where the usage lives: "What Antigravity stores", requirements 10 to 12
2. What one event is: requirements 1 and 2, the decisions on the key and on a model call without token counters
3. Records that differ for one request: requirement 14. No row was seen to change after it was written
4. Identity: requirement 2, the decision that the key holds no home. The key comes from the row itself, so a re-read
   and a `backfill` give the same keys. A conversion of the format: requirement 12 shows it
5. Token mapping: requirement 3 and the decisions on `input_tokens` and cache writes
6. Records that are not usage: requirement 1, the decisions on a model call without token counters and on counters
   at 0. Compaction: the known limits
7. Provider and model: requirement 4 and the decision on the provider. No cost of Antigravity's own was seen
8. Billing and price: requirement 10. Events are priced once at ingest from the table, and a model the table lacks
   is filled in `pricing-overrides.json`, as for the other sources. `gemini-4-hydrogen` is in the table
9. Timestamp: requirement 5 and the decisions on the step and the fallback time
10. Project: requirement 6, by the rule the other sources use, which covers a missing directory and a worktree. In a
    sandbox the workspace is `/work`, and requirement 11 files the events under the home's `project`
11. Agent and sidechain: requirement 6 and the known limits
12. Incremental reading: requirement 8 and the decision on the watermark
13. Retention: the known limits
14. Versions of the format: requirement 12, the decision to accept the risk of an unpublished format
15. Reading while the harness writes: requirement 7
16. Extra homes and untrusted input: requirement 11
17. Credentials in the data: requirement 13
18. `doctor`: requirement 12
19. Configuration: requirement 10
20. Tests and verification: requirement 15. No regression test applies, as the unit fixes nothing
21. README: requirement 13

## Beyond the request

1. Use the descriptors in the `agy` binary to decode instead of fixed field numbers. Cost: a descriptor parser and a
   dependency on the binary's location. Without it, a renumbering in a new release fails the `doctor` check and is
   fixed by hand.
