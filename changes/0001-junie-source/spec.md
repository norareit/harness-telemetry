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

## Requirements

1. A Junie session's LLM responses are recorded as events with `harness` `junie`, one event per entry of a response
   event's `modelUsage`.
2. `session_id` is the session directory's name. `message_id` is derived from the position of the response in
   `events.jsonl` and the entry's index in `modelUsage`, so that reading the same file again, in full or from where
   the last run stopped, gives the same keys and records nothing new.
3. Tokens map as `inputTokens` to `input_tokens`, `cacheInputTokens` to `cache_read_tokens`, `cacheCreateTokens` to
   `cache_write_5m_tokens`, and `outputTokens` to `output_tokens`. `reasoning_tokens` and `cache_write_1h_tokens`
   are 0.
4. `model` is the entry's `model`. `provider` is derived from the model name: `anthropic` for `claude-`, `openai` for
   `gpt-` and for the `o` series, `google` for `gemini-`, and null for any other name, which leaves such an event
   unpriced and visible to `doctor`'s "models priced".
5. `ts` is the start of the line's task, read from its task id in the device's local time zone. When that time lies
   outside the session's `createdAt` to `updatedAt`, or the task id does not parse, `ts` is the session's
   `createdAt`.
6. `project` is the session's `projectDir`, resolved to its repository root like the other harnesses' working
   directories. `git_branch` is null.
7. `agent` is the response's agent name. `is_sidechain` is true when the agent's kind is not `MainAgent`.
8. A run reads only what was added to `events.jsonl` since the previous run, and a line that is not complete yet is
   left for the next run.
9. A session directory without `events.jsonl`, or without response events in it, gives no events and no error.
10. Junie is a source in the configuration like the others, with `enabled`, the sessions directory, and `billing`
    defaulting to `free`.
11. Extra homes are read for Junie too, under `.junie/sessions`, with the rules every home has: the content is
    untrusted, a file is read only when its real path lies in the home, a malformed record is dropped, and an
    unreadable file is skipped without stopping the sync.
12. `doctor` has a check for Junie that reports the number of sessions and response events and, per session with a
    `summary.json`, compares the summed response events with `mainAgent.modelUsage`. A mismatch fails the check and
    names the session. The "extra homes" check counts Junie events per home.
13. The README describes the Junie source: where it reads, the key, the token mapping, the timestamp rule and its
    precision, and the provider rule.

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
  at the finest, and a task is minutes long. Reading the task id as local time is wrong by the time-zone difference
  for a session read on another device than the one that ran it, such as a synced home; the bounds check against
  the session's UTC `createdAt` and `updatedAt` catches the gross cases.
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
2. That `events.jsonl` is only ever appended to, also across a resumed session and a context compaction
3. That a session in an AgentRite sandbox home has the same layout, and what its `projectDir` holds there
4. Whether a response ever has more than one `modelUsage` entry, and whether subagents appear with another agent kind
5. That the task id's time is local time on the device that ran it, on a second session

## Beyond the request

1. Read the IDE plugin's Junie data as well, if it turns out to live elsewhere. Cost: a second reader and layout.
   Without it, IDE sessions are missing from the ledger, which is visible as a gap and can be added later.
