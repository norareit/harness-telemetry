# Read Junie CLI usage

## Context

The agent reads Claude Code and OpenCode. The maintainer is starting to use Junie CLI, JetBrains' coding agent, in
AgentRite projects, mostly in the sandbox, to spend the AI credits of a JetBrains subscription. Its token stream
belongs in the same ledger, so that the switching decision the project exists for covers it: what the measured
tokens would have cost at list prices and on the counterfactual targets. What JetBrains charges in credits is not
of interest.

What is known comes from Junie 26.11.4 on the desktop client, 342 session directories of which 9 hold usage. No
sandbox home has Junie data yet. The spec is drafted from that and is refined once the maintainer has run Junie a
few times, on the host and in the sandbox; see "Open before approval".

### What Junie stores

Each session is a directory `~/.junie/sessions/session-<YYMMDD>-<HHMMSS>-<suffix>/`. A session with usage has:

* `events.jsonl`, an append-only log. Every line is `{"kind", "taskId", "event"}`. A line with
  `kind: "SessionA2uxEvent"` whose `event.agentEvent.kind` is `"LlmResponseMetadataEvent"` is one LLM response. Its
  `event.agentEvent.modelUsage` is an array of `{model, inputTokens, cacheInputTokens, cacheCreateTokens,
  outputTokens, cost, time}`, one entry in every response seen, and `event.agentEvent.agent` names the agent
  (`{"kind": "MainAgent", "name": "main", ...}`)
* `summary.json`, with `projectDir`, `createdAt` and `updatedAt` in epoch milliseconds, and
  `mainAgent.modelUsage`: the per-model totals of the session
* `settings.json`, with the provider code, which is `jetbrains-ai` in every session seen

`~/.junie/sessions/index.jsonl` lists every session with `sessionId`, `createdAt`, `updatedAt` and `projectDir`.

Verified on one session with two models: the response events summed per model equal `summary.json`'s totals in all
four counters. Junie's `cost` of a response equals the list price exactly when `inputTokens` is read as excluding the
cached and cache-write tokens (gpt-6-luna: 1310 input, 1015 cache read, 20 cache write, $0.00014365), so the three
counters are disjoint, as Anthropic reports them.

A response event has no id, and its `time` is `0`. No line of `events.jsonl` carries a timestamp. The task id,
`task-<YYMMDD>-<HHMMSS>-<suffix>`, holds the local time the task started: the session id `session-261203-170829`
has `createdAt` 2026-12-03T16:08:29Z on a device at UTC+1.

333 of the 342 session directories hold only `transcript.md`, or `transcript.md` and an `events.jsonl` without
response events. Which kind of session that is, an IDE session, an older version, or one without LLM calls, is not
known.

Of the model names seen, `gpt-4.1-2025-04-14` and `gpt-4.1-mini-2025-04-14` are not in the price table, which has
them only as `gpt-4.1` and `gpt-4.1-mini`. Every other name seen is in it under the provider requirement 4 gives.

`~/.junie/secure_credentials.json` holds the login. The oldest session directory is from 2026-08-26, so Junie has
not deleted sessions in the three months seen.

## Requirements

1. A Junie session's LLM responses are recorded as events with `harness` `junie`, one event per entry of a response
   event's `modelUsage`.
2. `session_id` is the session directory's name. `message_id` is derived from the position of the response in
   `events.jsonl` and the entry's index in `modelUsage`, so that reading the same file again, in full or from where
   the last run stopped, gives the same keys and records nothing new.
3. Tokens map as `inputTokens` to `input_tokens`, `cacheInputTokens` to `cache_read_tokens`, `cacheCreateTokens` to
   `cache_write_5m_tokens`, and `outputTokens` to `output_tokens`. `reasoning_tokens` and `cache_write_1h_tokens`
   are 0. A counter missing from an entry counts as 0.
4. `model` is the entry's `model`. `provider` is derived from the model name: `anthropic` for `claude-`, `openai` for
   `gpt-` and for the `o` series, `google` for `gemini-`, and null for any other name, which leaves such an event
   unpriced and visible to `doctor`'s "models priced". Events of `gpt-4.1-2025-04-14` and
   `gpt-4.1-mini-2025-04-14` are priced at the rates of `gpt-4.1` and `gpt-4.1-mini`, and `doctor` passes on them.
5. `ts` is the start of the line's task. The task id's time is local time; the session's offset from UTC is the
   session id's time minus `createdAt`, rounded to the nearest 15 minutes, and `ts` is the task id's time minus
   that offset. When the task id or the session id does not parse, or the result lies more than a minute before
   `createdAt`, `ts` is the session's `createdAt`. A re-read gives the same `ts`, on any device.
6. `project` is the session's `projectDir`, resolved to its repository root like the other harnesses' working
   directories. `git_branch` is null.
7. `agent` is the response's agent name. `is_sidechain` is true when the agent's kind is not `MainAgent`.
8. A run reads only what was added to `events.jsonl` since the previous run, and a line that is not complete yet is
   left for the next run. A file has one resume point however many paths reach it, and the first sync after the
   change reads every session already on disk.
9. A session directory without `events.jsonl`, or without response events in it, gives no events and no error.
10. Junie is a source in the configuration like the others, with `enabled`, the sessions directory, and `billing`
    defaulting to `free`. `enabled` and `billing` apply to the extra homes too.
11. Extra homes are read for Junie too, under `.junie/sessions`, with the rules every home has: the content is
    untrusted, a file is read only when its real path lies in the home and it is a regular file, a record without the
    expected shape is dropped before it is keyed, and an unreadable file is skipped without stopping the sync. A
    home's events are filed under that home's `project`, and a directory reached twice is read once.
12. `doctor` has a check for Junie that lists the sessions with the same function as the reader, reports the number
    of sessions and response events and, per session with a `summary.json`, compares the summed response events
    with `mainAgent.modelUsage`. A mismatch fails the check and names the session. A session whose summary has usage
    and whose `events.jsonl` has no response event fails it too, which is how a change of the format would show.
    The "extra homes" check counts Junie events per home.
13. The README describes the Junie source: where it reads, the key, the token mapping, the timestamp rule and its
    precision, the provider rule, and that a Junie home holds the login in `secure_credentials.json`, so that a
    copy of one is kept private.
14. The reader is covered by unit tests on session fixtures that touch no real home and pass with an empty `HOME`.
    Before the change is put to use, a sync of a copy of a real Junie home gives the totals the `doctor` check
    reconciles.

## Decisions

* **The source is `events.jsonl`, not `summary.json`.** The summary has per-session totals only, which would give one
  row per session and model with one timestamp. The response events reconcile with it exactly, so the summary serves
  as the check (requirement 12) instead of the source.
* **The key is the position in the file.** A response has no id. The byte offset of its line in an append-only file
  is stable and is known to the incremental read without counting lines from the start. The alternatives were a
  hash of the line, which collides for two identical responses (identical counts do occur: two gpt-6-luna summaries
  of 1310 input tokens in one session), and the line number, which an incremental read would have to store per
  file. If Junie ever rewrites the file, the keys shift and the reconciliation in `doctor` shows it.
* **Task-level time.** No line carries a time, so the event time is the task's start. The dashboards bucket by hour
  at the finest, and a task is minutes long.
* **The offset comes from the session, not the device.** The session id holds the local time the session started
  and `createdAt` the same instant in UTC, so their difference is the time zone of the device that ran it. Reading
  the task id in the reading device's own zone was rejected: it is wrong by the difference for a home synced from
  another device or a sandbox with another zone. A bounds check against `updatedAt` was rejected too: `updatedAt`
  grows while the session runs, so a task could get one `ts` on the first read and another on a later one, and
  the event would be reported as changed. Only `createdAt`, which does not change, bounds the result. A session
  that runs across a change to or from daylight saving time has its later tasks an hour off, which an hourly
  bucket shows and nothing else depends on.
* **Dated model names are filled in `pricing-overrides.json`.** The two names the table lacks are snapshots of
  models it has, and covering a model with no table entry is what the file is for. A general rule that strips a
  date from any name is item 2 of "Beyond the request".
* **The key holds no home.** A session copied into two homes gives the same keys, so its events are stored once,
  under the project of the home read last. That is how Claude Code and OpenCode events behave.
* **An entry with every counter at 0 is recorded.** It costs $0, and `doctor` does not report it as unpriced
  (history-024). None was seen.
* **Cache writes count as 5-minute writes**, as for OpenCode: Junie reports no TTL.
* **Provider from the model name.** Junie routes every model through `jetbrains-ai`, a provider the price table does
  not have. The vendors behind the observed models (Anthropic, OpenAI, Google) are all in the table under their own
  name, and Junie's own cost matched their list prices. The Antigravity unit needs the same rule, so whichever of the
  two is built second shares it rather than repeating it.
* **No reasoning count.** A response event has none. The cost check above matched with output billed as reported, so
  whatever reasoning there was is in `outputTokens` and is billed at the output rate either way.
* **Junie's own cost is not stored.** The maintainer wants token counts and counterfactual prices, not the credit
  value, and storing it would need a new column.

## Non-goals

* Junie inside a JetBrains IDE, unless its sessions turn out to be the same directories (see "Open before approval")
* Junie's own `cost` figures and the session cost trajectory snapshots
* A git branch for Junie events
* Repricing Junie usage at JetBrains' credit rates

## Open before approval

To be settled from sessions the maintainer runs, and folded into the requirements above before the spec is approved:

1. Which sessions leave only `transcript.md`: a CLI session and an IDE session are run and compared
2. That `events.jsonl` is only ever appended to, also across a resumed session and a context compaction, and that
   a response is written once, with its final usage, rather than again as it streams
3. That a session in an AgentRite sandbox home has the same layout, and what its `projectDir` holds there
4. Whether a response ever has more than one `modelUsage` entry, and whether subagents appear with another agent kind
5. That the session id's and the task id's times are local time on the device that ran it, on a second session
6. Whether a request the provider rejects, and a context compaction, write a response event, and with what usage
7. Whether Junie deletes sessions after a time longer than the three months seen

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`:

1. Where the usage lives: "What Junie stores", requirements 9 to 12. Subagents: open point 4
2. What one event is: requirements 1 and 2, the decisions on the source and the key
3. Records that differ for one request: open point 2
4. Identity: requirement 2, the decision that the key holds no home. The key comes from the file's own layout, so a
   re-read and a `backfill` give the same keys. A conversion of the format: requirement 12 shows it
5. Token mapping: requirement 3 and the decisions on cache writes and reasoning
6. Records that are not usage: requirements 1 and 9, the decision on entries at 0. Rejections and compaction: open
   point 6
7. Provider and model: requirement 4, the decisions on the provider and on dated names. Junie's own cost is not
   stored, as its decision gives
8. Billing and price: requirements 4 and 10. Events are priced once at ingest from the table, and a model the table
   lacks is filled in `pricing-overrides.json`, as for the other sources
9. Timestamp: requirement 5 and the decision on the offset
10. Project: requirement 6, by the rule the other sources use, which covers a missing directory and a worktree. In a
    sandbox: open point 3
11. Agent and sidechain: requirement 7 and open point 4
12. Incremental reading: requirement 8
13. Retention: "What Junie stores" and open point 7
14. Versions of the format: requirement 12
15. Reading while the harness writes: the file is only appended to (open point 2), and requirement 8 reads complete
    lines only
16. Extra homes and untrusted input: requirement 11
17. Credentials in the data: requirement 13
18. `doctor`: requirement 12
19. Configuration: requirement 10
20. Tests and verification: requirement 14. No regression test applies, as the unit fixes nothing
21. README: requirement 13

## Beyond the request

1. Read the IDE plugin's Junie data as well, if it turns out to live elsewhere. Cost: a second reader and layout.
   Without it, IDE sessions are missing from the ledger, which is visible as a gap and can be added later.
2. Price any model name ending in a date as the name without it, when the table lacks the dated name. Cost: a rule
   in the price lookup that every source passes through. Without it, a new dated name is unpriced until it is
   filled in `pricing-overrides.json`, which `doctor`'s unpriced check reports.
