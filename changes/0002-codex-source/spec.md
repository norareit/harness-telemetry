# Read Codex usage

## Context

The agent reads Claude Code and OpenCode. AgentRite supports Codex, and the maintainer may use it more, on the host
and in the sandbox. Its token stream belongs in the same ledger, so that the switching decision the project exists
for covers it.

What is known comes from Codex 0.167.0: 6 sessions on the desktop client and 6 in the sandbox home `codex-check`,
started from the CLI, from `codex exec` and from the VS Code extension. The spec is drafted from that and is refined
once the maintainer has used Codex more; see "Open before approval".

### What Codex stores

Each session is an append-only JSONL file, `~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-<time>-<id>.jsonl`. Every line
is `{"timestamp", "ordinal", "type", "payload"}` with an ISO 8601 UTC `timestamp`. Relevant lines:

* `session_meta`, first: `payload.id`, `cwd`, `git.branch`, `model_provider` (`openai`), `source` (`cli`, `exec`,
  `vscode`), `cli_version`
* `turn_context`, one per turn: `payload.model` (`gpt-6.1-sol`), `cwd`
* `token_usage_record`, one per API response: `payload.session_id`, `thread_id`, `turn_id`, `response_id`
  (`resp_...`), and `usage`, `turn_token_usage` and `thread_token_usage`, each `{input_tokens, cached_input_tokens,
  cache_write_input_tokens, output_tokens, reasoning_output_tokens, total_tokens}`. `usage` is the response's own
* `event_msg` with `payload.type` `token_count`: the same `last_token_usage` and `total_token_usage`, plus rate
  limits. One session had 21 of these for 20 responses: they repeat

Verified on all 75 records: every `response_id` is unique within its session; `total_tokens` is `input_tokens +
output_tokens`, so `cached_input_tokens` is part of `input_tokens` and `reasoning_output_tokens` is part of
`output_tokens`, as OpenAI's API reports them; the `thread_token_usage` of a session's last record is the sum of the
`usage` of all its records. `cache_write_input_tokens` was 0 in every record. `thread_id` equalled `session_id` in
every record.

## Requirements

1. Every `token_usage_record` line is recorded as one event with `harness` `codex`. No event is made from a
   `token_count` line.
2. `session_id` is the record's `session_id`, and `message_id` its `response_id`. A record without a `response_id` is
   not recorded and `doctor` counts it.
3. Tokens map so that no token is counted twice: `cache_read_tokens` is `cached_input_tokens`,
   `cache_write_5m_tokens` is `cache_write_input_tokens`, `input_tokens` is `input_tokens` minus both, not below 0,
   `reasoning_tokens` is `reasoning_output_tokens`, and `output_tokens` is `output_tokens` minus
   `reasoning_output_tokens`, not below 0. `cache_write_1h_tokens` is 0. A counter missing from `usage` counts as 0.
4. `model` is the `payload.model` of the last `turn_context` before the record in the file, and `provider` the
   session's `model_provider`.
5. `ts` is the record line's `timestamp`.
6. `project` is the session's `cwd`, resolved to its repository root like the other harnesses' working directories,
   and `git_branch` its `git.branch`.
7. `agent` is the session's `source`. `is_sidechain` is true when the record's `thread_id` differs from its
   `session_id`.
8. A run reads only what was added to a rollout file since the previous run, and a line that is not complete yet is
   left for the next run. Model and session fields needed by a record further on in the file are known to a run that
   starts there. A file has one resume point however many paths reach it, and the first sync after the change reads
   every rollout file already on disk.
9. Codex is a source in the configuration like the others, with `enabled`, the sessions directory, and `billing`
   defaulting to `free`. `enabled` and `billing` apply to the extra homes too.
10. Extra homes are read for Codex too, under `.codex/sessions`, with the rules every home has: the content is
    untrusted, a file is read only when its real path lies in the home and it is a regular file, a record without the
    expected shape is dropped before it is keyed, and an unreadable file is skipped without stopping the sync. A
    home's events are filed under that home's `project`, and a directory reached twice is read once.
11. `doctor` has a check for Codex that lists the rollout files with the same function as the reader, and reports
    the number of rollout files and records, the records skipped for lack of a `response_id`, and per session
    whether the last record's `thread_token_usage` equals the sum of its records' `usage`. A mismatch fails the
    check and names the file. A file that holds `token_count` lines and no `token_usage_record` line fails it too,
    naming the file, since that is how a change of the format would show. The "extra homes" check counts Codex
    events per home.
12. The README describes the Codex source: where it reads, the key, why `token_count` is ignored, the token
    mapping, and that a Codex home holds the login in `auth.json`, so that a copy of one is kept private.
13. The reader is covered by unit tests on rollout fixtures that touch no real home and pass with an empty `HOME`.
    Before the change is put to use, a sync of a copy of a real Codex home gives the counts the `doctor` check
    reconciles.

## Decisions

* **`token_usage_record`, not `token_count`.** Both carry the same counts, but `token_count` repeats and has no id,
  which would need a dedupe rule of its own. `token_usage_record` has the API's `response_id`, the same kind of key
  as Claude Code's request id.
* **Input and output are made exclusive** (requirement 3), as the README's normalization promises for every harness:
  `output_tokens` excludes reasoning, and the cache counters are not part of `input_tokens`. Whether
  `cache_write_input_tokens` is part of `input_tokens` is not verified, because it was always 0; it is assumed to be,
  as `cached_input_tokens` is, and the floor at 0 keeps a wrong assumption from producing a negative count.
* **Cache writes count as 5-minute writes**, as for OpenCode: Codex reports no TTL.
* **Model from the turn, not the session.** The `session_meta` of a VS Code session had no model; every
  `turn_context` had one, and a model can change between turns.
* **`agent` holds the session's `source`.** It tells a CLI session from an `exec` run and an IDE session, which is
  what `agent` is for in this ledger: a way to tell how the harness was driven.
* **Archived sessions are not read.** Codex can move a rollout out of `sessions`. Its events are already recorded by
  then, and since the key holds no path, reading it again from elsewhere would add nothing.

* **The key holds no home.** A rollout file copied into two homes gives the same keys, so its events are stored
  once, under the project of the home read last. That is how Claude Code and OpenCode events behave, and a copy in
  two homes is a mistake of the configuration rather than usage to count twice.
* **A record with every counter at 0 is recorded.** It costs $0, and `doctor` does not report it as unpriced
  (history-024). Leaving it out would need a rule for which records are real.

## Non-goals

* The rate-limit figures in `token_count` (how much of the plan's window is used): the project measures tokens, not
  quota
* Codex's SQLite state databases, which the rollout files make unnecessary
* Pricing at ChatGPT plan rates

## Open before approval

To be settled from sessions the maintainer runs, and folded into the requirements above before the spec is approved:

1. That a subagent's records carry a `thread_id` other than the `session_id`, or else how a subagent shows
2. That a resumed or forked session appends to its file or starts a new one, and does not repeat records under the
   same `response_id`
3. That `cache_write_input_tokens`, when not 0, is part of `input_tokens`
4. That the sessions of a newer Codex release still write `token_usage_record`
5. What a session on a service tier other than `default` records: every `service_tier` seen is `default`, and the
   model name does not carry the tier. A tier priced differently would need a rule before such sessions are valued
6. Whether a request the API rejects, and a context compaction, write a `token_usage_record`. None of the sessions
   seen had either
7. Whether Codex deletes rollout files after a time. The oldest seen are from November 2026, which is all the
   history there is on the desktop client

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`:

1. Where the usage lives: "What Codex stores", requirements 9 to 11. Subagents: open point 1
2. What one event is: requirements 1 and 2, the decision on `token_usage_record`
3. Records that differ for one request: does not arise in one file, since every `response_id` was unique within its
   session. Across a resume or a fork: open point 2
4. Identity: requirement 2, the decision that the key holds no home. Both ids come from the record itself, so a
   re-read and a `backfill` give the same keys. A conversion of the format: open point 4
5. Token mapping: requirement 3 and its decision
6. Records that are not usage: requirement 1 and the decision on records at 0. Rejections and compaction: open
   point 6
7. Provider and model: requirement 4, the decision on the model from the turn. Tiers: open point 5. Codex records
   no cost of its own
8. Billing and price: requirement 9. Events are priced once at ingest from the table under `openai`, and a model the
   table lacks is filled in `pricing-overrides.json`, as for the other sources
9. Timestamp: requirement 5. The line's `timestamp` does not change, so a re-read gives the same value
10. Project: requirement 6, by the rule the other sources use, which covers a missing directory and a worktree
11. Agent and sidechain: requirement 7
12. Incremental reading: requirement 8
13. Retention: open point 7, and the decision on archived sessions
14. Versions of the format: requirement 11 and open point 4
15. Reading while the harness writes: the files are only appended to, and requirement 8 reads complete lines only
16. Extra homes and untrusted input: requirement 10
17. Credentials in the data: requirement 12
18. `doctor`: requirement 11
19. Configuration: requirement 9
20. Tests and verification: requirement 13. No regression test applies, as the unit fixes nothing
21. README: requirement 12

## Beyond the request

1. Read `~/.codex/archived_sessions` as well. Cost: a second directory per home. Without it, a session archived
   between two syncs loses what it added after the last one, which the five-minute timer makes rare and the
   reconciliation in `doctor` shows.
2. Honour `CODEX_HOME` as the default location of the sessions directory. Cost: one environment lookup. Without it, a
   user with `CODEX_HOME` set configures the path, and an empty Codex check in `doctor` shows that it is needed.
