# Collect Claude Code subagent transcripts

## Context

Claude Code writes a session's own transcript to `<projects root>/<project slug>/<session id>.jsonl`, and the
transcript of each subagent that session starts to `<projects root>/<project slug>/<session id>/subagents/agent-<agent
id>.jsonl`, next to an `agent-<agent id>.meta.json` that names the agent's type and model. The agent collects only the
first kind, so no usage of a subagent reaches the archive, the outbox, Postgres or the dashboard. A session that hands
most of its work to subagents shows only the orchestration it did itself.

### Observed behavior

A Claude Code session in `~/projects/agentrite` ran subagents for some hours on 2026-12-05. The session's last request
was in the day's archive file. The last request of its `implementer` subagent, `req_011ChifV9YsKuaXDVd1hsS5X`, was in
no archive file. On the desktop client, 109 subagent transcripts (about 90 MB, written from October to December 2026)
lie under `~/.claude/projects` and 6 under the configured sandbox homes, and none of their usage has been recorded.

### Expected behavior

Usage in a subagent transcript is recorded like usage in a session transcript, on the device and in every extra home.

### Steps to reproduce

1. In Claude Code, start a session that runs a subagent, and let the subagent answer at least once
2. Run `harness-usage sync`
3. Search the archive under `~/.local/share/harness-usage/events/` for a `requestId` from the subagent's transcript in
   `<session id>/subagents/`. It is not there, while the session's own requests are

### Root cause

`listTranscripts` lists the `*.jsonl` files directly inside each project directory and does not descend into the
session directories. Claude Code puts subagent transcripts one level deeper, under `<session id>/subagents/`, so they
are never listed. The extractor and `doctor` both use `listTranscripts`, so neither sees them. Confirmed against the
code and the data on the desktop client, as described above.

### Fix

`listTranscripts` also lists the `*.jsonl` files in `<session id>/subagents/` of every project directory. Everything
past the listing (the cursor per file, the parsing, the dedupe, the pricing, the checks on a home's files) applies to
these files unchanged.

### What the data shows

Checked on the desktop client on 2026-12-05, over every session and subagent transcript under `~/.claude/projects`:

* Each record of a subagent transcript carries the `sessionId` of the session that started it, and its assistant
  records carry `isSidechain: true`. The existing mapping therefore files the events under the parent session and sets
  `is_sidechain` with no change
* No `requestId` of a subagent transcript appears in its parent's transcript or in any other transcript, so reading
  subagent transcripts records no request twice. The only `requestId`s that appear in two files are in two top-level
  transcripts of different sessions, as before this unit
* A session directory holds `subagents/` or `tool-results/`, and nothing else

## Requirements

1. Every `*.jsonl` file in `<project slug>/<session id>/subagents/` under a Claude Code projects root is read as a
   transcript, under the device's own root and under the `.claude/projects` of every extra home.
2. An assistant record in such a file gives the same event the same record would give in a session transcript: the
   same `session_id`, `message_id`, tokens, cost, `project` and `is_sidechain`, under the same dedupe.
3. A subagent transcript is resumed from its own cursor, so a sync reads only what was appended since the last one.
4. A subagent transcript in an extra home is read only under the rules every file of a home has: its real path lies
   in the home and it is a regular file. A symlinked session or `subagents` directory that leads out of the home
   gives no events.
5. The first `sync` after the fix records the usage of every subagent transcript still on disk, with no `backfill`
   needed, since such a file has no cursor yet.
6. `doctor` counts subagent transcripts in its transcript checks, as it lists transcripts with the same function as
   the extractor.
7. The unit suite has a regression test with a projects root holding a session transcript and a subagent transcript,
   which fails on the code before the fix and passes after it.

## Decisions

* **Read exactly `<session id>/subagents/*.jsonl`, not every `*.jsonl` below a project directory.** The layout is
  known and fixed. A recursive walk would also enter `tool-results/`, which holds the output of tools and no usage,
  and any directory a later Claude Code adds, whose files may not be transcripts at all. Rejected: the recursive walk.
  When Claude Code adds another place for transcripts, the listing is extended then.
* **No change to the event's shape.** The records already give the parent's `session_id` and `is_sidechain: true`.
  A subagent's usage therefore counts toward its session, and the existing `is_sidechain` column tells it apart.
  Rejected: a session id of its own per subagent, which would split one piece of work into several sessions on the
  dashboard.
* **`agent` keeps its current source, the record's `attributionSkill`.** Filling it from the subagent's
  `.meta.json` would be a second input per transcript, and the request needs only the usage collected; see "Beyond
  the request".

## Non-goals

* OpenCode. It stores a subagent run as a child session in the same database, and the agent already reads every
  message of every session and sets `is_sidechain` from the session's parent. Checked on the desktop client: 1,876
  assistant messages of child sessions in the database, and 2,079 OpenCode lines with `is_sidechain: true` in the
  archive.
* Subagent usage that Claude Code has already deleted. Transcripts are kept about 30 days, and what was deleted before
  the fix is lost.
* A change to the dashboard. Subagent usage appears in the existing panels as soon as it is shipped.

## Beyond the request

1. Fill `agent` with the subagent's type (`implementer`, `reviewer`, ...) from the transcript's `.meta.json`. It costs
   a second file read per subagent transcript, its validation as untrusted input in a home, and tests. Without it,
   usage can be split into main session and subagents by `is_sidechain`, but not by role.
2. A dashboard panel that splits usage by `is_sidechain`. It costs a query edit in the hand-formatted dashboard file.
   Without it, the split is available only by querying Postgres directly.
