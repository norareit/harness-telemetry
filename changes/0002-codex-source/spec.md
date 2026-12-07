# Read Codex usage

## Context

The agent reads Claude Code and OpenCode. AgentRite supports Codex, and the maintainer may use it more, on the host
and in the sandbox. Its token stream belongs in the same ledger, so that the switching decision the project exists
for covers it.

The spec was first drafted from Codex 0.167.0: 6 sessions on the desktop client and 6 in the sandbox home
`codex-check`. It was settled on 2026-12-07 from 25 rollout files with 179 records, written by Codex 0.167.0 to
0.174.0 on the desktop client and in 7 AgentRite sandbox homes, started from the CLI, from `codex exec` and from the
VS Code extension, among them a resumed session, a subagent and a session on the `priority` service tier.

### What Codex stores

Each session is an append-only JSONL file, `~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-<time>-<id>.jsonl`. Every line
is `{"timestamp", "ordinal", "type", "payload"}` with an ISO 8601 UTC `timestamp`. Relevant lines:

* `session_meta`, first: `payload.id`, `cwd`, `git.branch`, `model_provider` (`openai`), `source` (`cli`, `exec`,
  `vscode`, or an object for a subagent), `cli_version`
* `turn_context`, one per turn: `payload.model` (`gpt-6.1-sol`), `cwd`
* `event_msg` with `payload.type` `thread_settings_applied`: `thread_settings`, among them `service_tier` (`default`
  or `priority`)
* `token_usage_record`, one per API response: `payload.session_id`, `thread_id`, `turn_id`, `response_id`
  (`resp_...`), and `usage`, `turn_token_usage` and `thread_token_usage`, each `{input_tokens, cached_input_tokens,
  cache_write_input_tokens, output_tokens, reasoning_output_tokens, total_tokens}`. `usage` is the response's own
* `event_msg` with `payload.type` `token_count`: the same `last_token_usage` and `total_token_usage`, plus rate
  limits. One session had 21 of these for 20 responses: they repeat

Verified on all 179 records:

* Every `response_id` is unique, across all files
* `total_tokens` is `input_tokens + output_tokens`, so `cached_input_tokens` is part of `input_tokens` and
  `reasoning_output_tokens` is part of `output_tokens`, as OpenAI's API reports them
* The `thread_token_usage` of a file's last record is the sum of the `usage` of all its records
* `cache_write_input_tokens` was 0 in every record, while 172 of them read from the cache, with up to 91,439 input
  tokens. Codex reports caching as reads only
* `thread_id` equals `session_id` in every record but a subagent's

A subagent gets a rollout file of its own. It holds two `session_meta` lines: its own first, with `source`
`{"subagent": {"thread_spawn": {"parent_thread_id", "agent_role", ...}}}` and a `forked_from_id` naming the parent,
and then a copy of the parent's. Its records carry the parent's `session_id` and the subagent's own `thread_id`, and
none of them repeats a record of the parent's file. A resumed session goes on writing to its own file: one session
holds records 9 hours apart. No file other than a subagent's has a `forked_from_id`.

The tier a turn runs on is in `thread_settings_applied`, and the model name does not carry it. OpenCode reports the
same fast tier as the model name with `-fast` appended, and `pricing-overrides.json` prices `openai/gpt-6.1-sol-fast`
and `openai/gpt-6.2-sol-fast` (history-022, history-023).

`~/.codex/auth.json` holds the login, on the desktop client and in every sandbox home with Codex. No request the API
rejected and no compaction was seen, and one turn was aborted.

## Requirements

1. Every `token_usage_record` line is recorded as one event with `harness` `codex`. No event is made from a
   `token_count` line.
2. `session_id` is the record's `session_id`, and `message_id` its `response_id`. A record without a `response_id` is
   not recorded and `doctor` counts it.
3. Tokens map so that no token is counted twice: `cache_read_tokens` is `cached_input_tokens`,
   `cache_write_5m_tokens` is `cache_write_input_tokens`, `input_tokens` is `input_tokens` minus both, not below 0,
   `reasoning_tokens` is `reasoning_output_tokens`, and `output_tokens` is `output_tokens` minus
   `reasoning_output_tokens`, not below 0. `cache_write_1h_tokens` is 0. A counter missing from `usage` counts as 0.
4. `model` is the `payload.model` of the last `turn_context` before the record in the file, with `-fast` appended
   when the `service_tier` of the last `thread_settings_applied` before the record is `priority`. `provider` is the
   `model_provider` of the file's first `session_meta`.
5. `ts` is the record line's `timestamp`.
6. `project` is the `cwd` of the file's first `session_meta`, resolved to its repository root like the other
   harnesses' working directories, and `git_branch` its `git.branch`.
7. `agent` is the `source` of the file's first `session_meta` when that is a string, and the `agent_role` of a
   subagent's `source` otherwise. `is_sidechain` is true when the record's `thread_id` differs from its
   `session_id`.
8. A run reads only what was added to a rollout file since the previous run, and a line that is not complete yet is
   left for the next run. Model and session fields needed by a record further on in the file are known to a run that
   starts there. A file has one resume point however many paths reach it, hard links excepted as the known limits give,
   and the first sync after the change reads every rollout file already on disk.
9. Codex is a source in the configuration like the others, with `enabled`, the sessions directory, and `billing`
   defaulting to `free`. `enabled` and `billing` apply to the extra homes too.
10. Extra homes are read for Codex too, under `.codex/sessions`, with the rules every home has: the content is
    untrusted, a file is read only when its real path lies in the home and it is a regular file, a record without the
    expected shape is dropped before it is keyed, and an unreadable file is skipped without stopping the sync. A
    home's events are filed under that home's `project`, and a directory reached twice is read once.
11. `doctor` has a check for Codex that lists the rollout files with the same function as the reader, and reports
    the number of rollout files and records, the records skipped for lack of a `response_id`, and per file whether
    the last record's `thread_token_usage` equals the sum of its records' `usage`. A mismatch fails the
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
  as `cached_input_tokens` is, and the floor at 0 keeps a wrong assumption from producing a negative count. It is a
  known limit, below.
* **Cache writes count as 5-minute writes**, as for OpenCode: Codex reports no TTL.
* **Model from the turn, not the session.** The `session_meta` of a VS Code session had no model; every
  `turn_context` had one, and a model can change between turns.
* **`agent` holds the session's `source`.** It tells a CLI session from an `exec` run and an IDE session, which is
  what `agent` is for in this ledger: a way to tell how the harness was driven. For a subagent it holds the role,
  as Claude Code and OpenCode subagents carry theirs.
* **The first `session_meta` of a file describes it.** A subagent's file also holds a copy of its parent's, which
  describes another session.
* **The fast tier is recorded as `<model>-fast`.** Codex's `priority` tier is OpenAI's fast tier, billed at twice the
  base rates. Recording the base name would price it at half its cost. Naming it as OpenCode does makes the two
  harnesses' usage of one tier one model on the dashboard, and the overrides already in place price it. A column for
  the tier was the alternative, and was rejected: every source and the price lookup would have to learn it, for one
  tier of one provider.
* **A fork or a resume needs no rule of its own.** A resume appends to its file, and a fork starts a new file whose
  records have `response_id`s of their own. A record copied into a second file would have the same `session_id` and
  `response_id`, so the key would store it once.
* **Archived sessions are not read.** Codex can move a rollout out of `sessions`. Its events are already recorded by
  then, and since the key holds no path, reading it again from elsewhere would add nothing.
* **The key holds no home.** A rollout file copied into two homes gives the same keys, so its events are stored
  once, under the project of the home read last. That is how Claude Code and OpenCode events behave, and a copy in
  two homes is a mistake of the configuration rather than usage to count twice.
* **A record with every counter at 0 is recorded.** It costs $0, and `doctor` does not report it as unpriced
  (history-024). Leaving it out would need a rule for which records are real.
* **Known limits.** These are not settled by the data, and the unit is approved without them:
    * Cache writes. Codex reported none in any record, including those that read from the cache, so how it counts
      them is not known. If it ever reports some and they are not part of `input_tokens`, the input is undercounted
      by that many tokens, and no check shows it
    * Rejected requests and compaction. None was seen. One that writes a `token_usage_record` is recorded like any
      record; one that writes none is not visible to any reader
    * Retention. Whether Codex deletes rollout files is not known. A file deleted after a sync has read it loses
      nothing; one deleted before loses what the sync had not read, which with the five-minute timer happens only
      while the agent is stopped
    * Other tiers. Only `default` and `priority` were seen. A turn on another tier is recorded under its base model
    * Hard-linked rollout files. Codex was not seen to make hard links. When one rollout file is reached through hard
      links under more than one path, and a later run reads it by another path than an earlier one, the file gets a
      second resume point and is read again from its start; its records keep their keys, so nothing is counted
      twice, though its events may move to the project of the other path. Supporting them would key the resume point
      by file identity, where an inode reused after a deletion could make a run skip the start of a new file. Declined
      after the first review, as for Junie in unit 0001

## Non-goals

* The rate-limit figures in `token_count` (how much of the plan's window is used): the project measures tokens, not
  quota
* Codex's SQLite state databases, which the rollout files make unnecessary
* Pricing at ChatGPT plan rates

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`:

1. Where the usage lives: "What Codex stores", requirements 9 to 11. A subagent's file lies beside the others
2. What one event is: requirements 1 and 2, the decision on `token_usage_record`
3. Records that differ for one request: does not arise, since every `response_id` was unique across all files. A
   resume or a fork: the decision on them
4. Identity: requirement 2, the decision that the key holds no home. Both ids come from the record itself, so a
   re-read and a `backfill` give the same keys. A conversion of the format: requirement 11 shows it
5. Token mapping: requirement 3 and its decision
6. Records that are not usage: requirement 1 and the decision on records at 0. Rejections and compaction: the known
   limits
7. Provider and model: requirement 4, the decisions on the model from the turn and on the fast tier. Other tiers:
   the known limits. Codex records no cost of its own
8. Billing and price: requirement 9. Events are priced once at ingest from the table under `openai`, and a model the
   table lacks is filled in `pricing-overrides.json`, as for the other sources. Every model seen is in one of them
9. Timestamp: requirement 5. The line's `timestamp` does not change, so a re-read gives the same value
10. Project: requirement 6, by the rule the other sources use, which covers a missing directory and a worktree
11. Agent and sidechain: requirement 7 and the decisions on `agent` and the first `session_meta`
12. Incremental reading: requirement 8
13. Retention: the known limits, and the decision on archived sessions
14. Versions of the format: requirement 11. Releases 0.167.0 to 0.174.0 write the same lines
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
