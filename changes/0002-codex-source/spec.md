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
   `reasoning_output_tokens`, not below 0. `cache_write_1h_tokens` is 0.
4. `model` is the `payload.model` of the last `turn_context` before the record in the file, and `provider` the
   session's `model_provider`.
5. `ts` is the record line's `timestamp`.
6. `project` is the session's `cwd`, resolved to its repository root like the other harnesses' working directories,
   and `git_branch` its `git.branch`.
7. `agent` is the session's `source`. `is_sidechain` is true when the record's `thread_id` differs from its
   `session_id`.
8. A run reads only what was added to a rollout file since the previous run, and a line that is not complete yet is
   left for the next run. Model and session fields needed by a record further on in the file are known to a run that
   starts there.
9. Codex is a source in the configuration like the others, with `enabled`, the sessions directory, and `billing`
   defaulting to `free`.
10. Extra homes are read for Codex too, under `.codex/sessions`, with the rules every home has: the content is
    untrusted, a file is read only when its real path lies in the home, a malformed record is dropped, and an
    unreadable file is skipped without stopping the sync.
11. `doctor` has a check for Codex that reports the number of rollout files and records, the records skipped for
    lack of a `response_id`, and per session whether the last record's `thread_token_usage` equals the sum of its
    records' `usage`. A mismatch fails the check and names the file. The "extra homes" check counts Codex events per
    home.
12. The README describes the Codex source: where it reads, the key, why `token_count` is ignored, and the token
    mapping.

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

## Beyond the request

1. Read `~/.codex/archived_sessions` as well. Cost: a second directory per home. Without it, a session archived
   between two syncs loses what it added after the last one, which the five-minute timer makes rare and the
   reconciliation in `doctor` shows.
2. Honour `CODEX_HOME` as the default location of the sessions directory. Cost: one environment lookup. Without it, a
   user with `CODEX_HOME` set configures the path, and an empty Codex check in `doctor` shows that it is needed.
