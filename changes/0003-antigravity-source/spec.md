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

## Requirements

1. Every `gen_metadata` row whose `data` holds `ModelUsageStats` is recorded as one event with `harness`
   `antigravity`.
2. `session_id` is the conversation id, the database's file name without `.db`. `message_id` is derived from the
   row's `idx`, so that reading the database again records nothing new.
3. Tokens map as `cache_read_tokens` from `cache_read_tokens`, `cache_write_5m_tokens` from `cache_write_tokens`,
   `input_tokens` from `input_tokens` minus `cache_read_tokens`, not below 0, `reasoning_tokens` from
   `thinking_output_tokens`, and `output_tokens` from `output_tokens` minus `thinking_output_tokens`, not below 0.
   `cache_write_1h_tokens` is 0.
4. `model` is the model name in the row (field 19 of field 1). `provider` is derived from the model name by the rule
   the Junie unit defines: `google` for `gemini-`, `anthropic` for `claude-`, `openai` for `gpt-` and the `o` series,
   and null otherwise.
5. `ts` is the creation time of the step the generation belongs to. When no step can be matched, it is the
   conversation's `last_modified_time`.
6. `project` is the path of the conversation's first `file://` workspace URI, resolved to its repository root like the
   other harnesses' working directories, and null when there is none. `git_branch` is null, and so is `agent`.
   `is_sidechain` is false.
7. Every database is opened read-only, and a running `agy` is not disturbed by a sync.
8. A run re-reads only the conversations modified since the previous run.
9. The protobuf is decoded by the agent's own code, with no new dependency. A `data` blob that does not decode, or
   decodes without usage, gives no event and no error.
10. Antigravity is a source in the configuration like the others, with `enabled`, the `antigravity-cli` directory,
    and `billing` defaulting to `free`.
11. Extra homes are read for Antigravity too, under `.gemini/antigravity-cli`, with the rules every home has: the
    content is untrusted, a file is read only when its real path lies in the home, a malformed record is dropped,
    and an unreadable file is skipped without stopping the sync.
12. `doctor` has a check for Antigravity that reports the number of conversations, generations and events, and fails
    when a generation row holds a model call (field 1) without usage or without a model name, naming the
    conversation. That is the sign of a changed format. The "extra homes" check counts Antigravity events per home.
13. The README describes the Antigravity source: where it reads, that it depends on an unpublished format and how
    `doctor` shows a change in it, the key, the token mapping and the timestamp rule.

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

## Beyond the request

1. Use the descriptors in the `agy` binary to decode instead of fixed field numbers. Cost: a descriptor parser and a
   dependency on the binary's location. Without it, a renumbering in a new release fails the `doctor` check and is
   fixed by hand.
