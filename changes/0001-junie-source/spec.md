# Read Junie CLI usage

## Context

The agent reads Claude Code and OpenCode. The maintainer is starting to use Junie CLI, JetBrains' coding agent, in
AgentRite projects, mostly in the sandbox, to spend the AI credits of a JetBrains subscription. Its token stream
belongs in the same ledger, so that the switching decision the project exists for covers it: what the measured
tokens would have cost at list prices and on the counterfactual targets. What JetBrains charges in credits is not
of interest.

The spec was first drafted from Junie 26.11.4 on the desktop client, 342 session directories of which 9 held usage.
It was settled on 2026-12-07 from 369 session directories on the desktop client and in 10 AgentRite sandbox homes,
26 of them with 1,430 responses, among them two sessions with a subagent and one that JetBrains Air started from
IntelliJ.

### What Junie stores

Each session is a directory `~/.junie/sessions/session-<YYMMDD>-<HHMMSS>-<suffix>/`. A session with usage has:

* `events.jsonl`, an append-only log. Every line is `{"kind", "taskId", "event"}`. A line with
  `kind: "SessionA2uxEvent"` whose `event.agentEvent.kind` is `"LlmResponseMetadataEvent"` is one LLM response. Its
  `event.agentEvent.modelUsage` is an array of `{model, inputTokens, cacheInputTokens, cacheCreateTokens,
  outputTokens, cost, time}`, one entry in every one of the 1,430 responses seen, and `event.agentEvent.agent`
  names the agent: `{"kind": "MainAgent", "name": "main", ...}`, or for a subagent `{"kind": "CustomAgent", "name":
  "reviewer", ...}`
* `summary.json`, with `projectDir`, `createdAt` and `updatedAt` in epoch milliseconds, `mainAgent.modelUsage`: the
  per-model totals of the main agent, and `subagents`, each with a `name` and the `modelUsage` totals of that
  subagent
* `settings.json`, with the provider code: `jetbrains-ai`, or a proxy setting such as `proxy:<name>` in the session
  JetBrains Air started

`~/.junie/sessions/index.jsonl` lists every session with `sessionId`, `createdAt`, `updatedAt` and `projectDir`.

In each of the 23 sessions with usage and a `summary.json`, the response events summed per agent and model equal
the summary's totals in all four counters: the main agent's against `mainAgent.modelUsage`, and a subagent's against
its entry in `subagents`. Three sessions from August and September 2026 have usage and no `summary.json`; their
`createdAt` and `projectDir` are only in `index.jsonl`.

Junie's `cost` of a response equals the list price exactly when `inputTokens` is read as excluding the cached and
cache-write tokens (gpt-6-luna: 1310 input, 1015 cache read, 20 cache write, $0.00014365), so the three counters are
disjoint, as Anthropic reports them.

A response event has no id, and the `time` of its `modelUsage` entries is `0`. Every line of `events.jsonl`
carries a top-level `timestampMs`, the time it was written in epoch milliseconds, which is UTC: all lines of the 32
files with events on the desktop client and in the sandbox homes, back to August 2026, and all 1,430 response lines,
none of them before its session's `createdAt`. Within a file the times only go forward. The session id and the task
id, `task-<YYMMDD>-<HHMMSS>-<suffix>`, hold local times, which differ from UTC by the zone of the device that ran
the session.

The other session directories hold no response event. 336 of them hold `settings.json` and a `transcript.md` with
nothing but its heading: sessions closed before a prompt. The rest hold an `events.jsonl` with a few lines of setup
and no response. The one failed task seen wrote no response event, and the sessions that dropped context
(`ContextWindowInvalidatedEvent`, `UserMessagesDroppedFromHistory`) still reconcile with their summaries.

JetBrains Air, started from IntelliJ, runs Junie as an agent, and that Junie writes its sessions to
`~/.junie/sessions` with the same layout as the CLI.

Of the model names seen, `gpt-4.1-2025-04-14` and `gpt-4.1-mini-2025-04-14` are not in the price table, which has
them only as `gpt-4.1` and `gpt-4.1-mini`. Every other name seen is in it under the provider requirement 4 gives.

`secure_credentials.json` in `.junie` holds the login, on the desktop client and in sandbox homes. A sandbox home has
the same layout, with `projectDir` `/work`. The oldest session directory is from 2026-08-26, so Junie has not deleted
sessions in the three months seen.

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
5. `ts` is the response line's own `timestampMs`. A response line without a finite numeric `timestampMs` lacks the
   expected shape and is dropped as requirement 11 has it, so the session no longer reconciles in `doctor`. A
   re-read gives the same `ts`, on any device.
6. `project` is the session's `projectDir`, resolved to its repository root like the other harnesses' working
   directories. `git_branch` is null. A session's `createdAt` and `projectDir` are read from its `summary.json`, and
   from its entry in `index.jsonl` when it has no `summary.json`.
7. `agent` is the response's agent name. `is_sidechain` is true when the agent's kind is not `MainAgent`.
8. A run reads only what was added to `events.jsonl` since the previous run, and a line that is not complete yet is
   left for the next run. A file has one resume point however many paths reach it, hard links excepted as the known
   limits give, and the first sync after the change reads every session already on disk.
9. A session directory without `events.jsonl`, or without response events in it, gives no events and no error. A
   session with response events and no `createdAt` in either its `summary.json` or `index.jsonl` gives no events and
   no error either, and is left unread, so that a later run reads it in full once it has one.
10. Junie is a source in the configuration like the others, with `enabled`, the sessions directory, and `billing`
    defaulting to `free`. `enabled` and `billing` apply to the extra homes too.
11. Extra homes are read for Junie too, under `.junie/sessions`, with the rules every home has: the content is
    untrusted, a file is read only when its real path lies in the home and it is a regular file, a record without the
    expected shape is dropped before it is keyed, and an unreadable file is skipped without stopping the sync. A
    home's events are filed under that home's `project`, and a directory reached twice is read once.
12. `doctor` has a check for Junie that lists the sessions with the same function as the reader, reports the number
    of sessions and response events and, per session with a `summary.json`, compares the response events summed per
    agent and model with the summary: the main agent's with `mainAgent.modelUsage`, and each subagent's with its
    entry in `subagents`. A mismatch fails the check and names the session. Sessions with usage and no
    `summary.json`, and those requirement 9 leaves unread, are counted and do not fail it. A session whose summary has
    usage and whose `events.jsonl` has no response event fails it too, which is how a change of the format would show.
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
  file. If Junie ever rewrites the file, the keys shift, which the reconciliation in `doctor` shows only when the
  totals change as well.
* **Each response has its own time.** The line's `timestampMs` is in UTC, so it needs no time zone and gives the
  same `ts` on any device. The approved spec took the task's start from the task id, shifted by the session's
  offset from UTC, on the reading that no line carries a time; that reading was wrong, and the task's start put
  every response of a task at one instant, minutes before most of them. It was replaced after the approval, on the
  human's decision. A fallback to `createdAt` for a line without a time was rejected: every line seen has one, and
  a line without one is a change of the format, which `doctor` should show rather than hide.
* **A session without a creation time is left unread.** None was seen. Its `projectDir` comes from the same entry
  as `createdAt`, so without one its events would have no project. Leaving it unread lets a later run read it in
  full once Junie writes the entry. Reading it with a null project was rejected, since the events would be stored
  under no project for good.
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
* **The check reconciles per agent.** The summary keeps a subagent's totals apart from the main agent's, so summing
  every response against `mainAgent.modelUsage` fails for every session with a subagent.
* **`index.jsonl` stands in for a missing summary.** Three older sessions with usage have none, and leaving them out
  would lose their usage. The index has the same `createdAt` and `projectDir`. It has no totals, so those sessions
  are not reconciled.
* **Sessions started from an IDE need nothing of their own.** JetBrains Air runs Junie, which writes the same session
  directories, and the provider rule does not read the provider code.
* **Known limits.** These are not settled by the data, and the unit is approved without them:
    * Retention. Whether Junie deletes sessions after more than the three months seen is not known. A session
      deleted after a sync has read it loses nothing; one deleted before loses what the sync had not read, which
      with the five-minute timer happens only while the agent is stopped
    * Rewritten files. No `events.jsonl` was seen to be rewritten, and every one reconciles with its summary. If
      Junie rewrites one, the keys shift. The `doctor` check fails on that session only when the totals change as
      well; a rewrite that keeps them is not detected, since requirement 12 compares totals and not positions
    * Hard-linked session files. Junie makes no hard links, and none was seen. When one `events.jsonl` is reached
      through hard links under more than one path, and a later sync prefers another path than an earlier one, the
      file gets a second resume point and is read again from its start; its events keep their keys, so they replace
      themselves rather than add up, though they may move to the project of the other path. In an extra home, when
      two paths to hard links of one file lie one inside the home and one outside, the file may be left unread.
      Nothing outside a home is read either way. Supporting them would key the resume point of the line reader the
      Claude Code source shares by file identity instead of by path, which changes that source's stored cursors, and
      was declined after the third review

## Non-goals

* JetBrains AI Assistant's own chat in the IDE, which is not Junie and keeps a log of its own
* Junie's own `cost` figures and the session cost trajectory snapshots
* A git branch for Junie events
* Repricing Junie usage at JetBrains' credit rates

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`:

1. Where the usage lives: "What Junie stores", requirements 9 to 12. Subagents write to the session's own file
2. What one event is: requirements 1 and 2, the decisions on the source and the key
3. Records that differ for one request: does not arise. Every session's responses sum to Junie's own totals, so no
   response is written twice
4. Identity: requirement 2, the decision that the key holds no home. The key comes from the file's own layout, so a
   re-read and a `backfill` give the same keys. A conversion of the format: requirement 12 shows it
5. Token mapping: requirement 3 and the decisions on cache writes and reasoning
6. Records that are not usage: requirements 1 and 9, the decision on entries at 0. A failed task writes no response
   event, and sessions that dropped context reconcile, so a compaction call is in the events if Junie counts it
7. Provider and model: requirement 4, the decisions on the provider and on dated names. Junie's own cost is not
   stored, as its decision gives
8. Billing and price: requirements 4 and 10. Events are priced once at ingest from the table, and a model the table
   lacks is filled in `pricing-overrides.json`, as for the other sources
9. Timestamp: requirement 5 and the decision that each response has its own time
10. Project: requirement 6, by the rule the other sources use, which covers a missing directory and a worktree. In a
    sandbox `projectDir` is `/work`, and requirement 11 files the events under the home's `project`
11. Agent and sidechain: requirement 7
12. Incremental reading: requirement 8
13. Retention: the known limits
14. Versions of the format: requirement 12
15. Reading while the harness writes: the file is only appended to, and requirement 8 reads complete lines only.
    The known limits give what happens if it is not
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
