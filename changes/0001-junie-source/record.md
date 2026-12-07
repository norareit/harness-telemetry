---
kind: feature
status: implemented
timestamp: 2026-12-04T12:32:05Z
---

# Read Junie CLI usage

## Log

- 2026-12-04T12:32:05Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec from Junie 26.11.4's
  data on the desktop client. It holds open points to settle from sessions the maintainer runs before approval. The
  status is `draft`
- 2026-12-06T18:07:32Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, held the spec against
  `docs/harness-checklist.md` and added a section that names where each item is answered. Requirement 5 now takes the
  time zone from the session instead of the reading device, and two dated model names the price table lacks are priced
  through `pricing-overrides.json`. The status stays `draft`
- 2026-12-07T17:12:56Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, settled the open points from the
  sessions run on the desktop client and in the sandbox homes, and removed the section. The reconciliation is now per
  agent, since the summary keeps a subagent's totals apart, and sessions without a summary take their creation time and
  project from the index. Retention and a rewritten file are known limits. The status stays `draft`
- 2026-12-07T17:15:38Z [human] approved the spec. The status is `approved`
- 2026-12-07T17:19:39Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan. It first extracts the
  incremental line reader from the Claude Code source in a refactoring commit, then adds the Junie source, its doctor
  check and the README section. The spec does not say what a session with response events and no creation time in either
  summary.json or index.jsonl gives; none was seen, and the plan reads it as giving no events and no error, as
  requirement 9 has it, with the doctor check counting it without failing. The human may want to confirm that reading.
  The status stays `approved`
- 2026-12-07T17:22:04Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-07T17:22:16Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added a task to the plan: the
  shared line reader is to read no further than the size it saw at the start. As extracted, a file that grows while it
  is read can leave the cursor inside a line, which the Junie keys, being byte offsets, cannot take. This changes the
  Claude Code source too: lines appended during a read are now read by the next run rather than by both
- 2026-12-07T17:23:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the test of that task fail on
  the commit before the fix, 62416f9 with the test file of 5987768: 4 of its 5 tests pass, and the new one reports 50002
  lines where 50001 are expected
- 2026-12-07T17:23:50Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, corrected one expected value of
  the junieTs test committed in 767dc5f: a task 29 seconds before createdAt keeps its own time, as requirement 5 allows
  a minute
- 2026-12-07T18:22:17Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran the suites on the tree of
  97dae45: `npm test` in `agent/` passes 326 of 326, and so does `HOME=$(mktemp -d) npm test`. The plan named
  `HOME= npm test`, with HOME set to nothing: that run fails one test,
  `expandHomes: ~ is expanded in home and in a project override`, which also fails that way on 30caabb, before this
  unit, and was left as it is. The plan now names the empty directory. The tests of the line reader, the Junie source
  and doctor, 87 of them, pass with HOME set to nothing too
- 2026-12-07T18:22:17Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, verified on a copy of the
  `sessions` directory of the sandbox's own Junie home, leaving the login out of the copy: `sync --no-ship` with a
  throwaway config and data directory recorded 69 events of 1 session, their sums per model equal `summary.json` in all
  four counters for gpt-6-luna, gemini-3.5-flash-lite and gemini-4-neon, `doctor --only "junie sessions"` passed with 69
  response events, and a second sync recorded nothing. With the sandbox's `models.json`, `models priced` passed on the
  three models. The session has no subagent, so a subagent's reconciliation is covered by unit tests only. The live
  installation was not touched
- 2026-12-07T18:22:18Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, found that the data differs from
  the spec's account: all 587 lines of that session's `events.jsonl` carry a `timestampMs`, where the spec says no line
  carries a timestamp. Requirement 5 was built as approved, so its 69 events all have the task's start,
  2026-12-07T13:54:18Z, while the lines of its first and last response say 13:54:19 and 13:57:14. Whether to use the
  line's time is for the human to decide
- 2026-12-07T18:22:18Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted the limits of what was
  verified. A session with no creation time in `summary.json` or `index.jsonl` is left unread, so that a later run reads
  it once it has one; this is the plan's reading, which the human has yet to confirm. One resume point per file was
  tested for symlinks within one sessions directory, not for a file reached from two homes. `doctor` was not run while
  Junie was writing a session, where a summary that lags behind the events would show as a mismatch. Since the
  extraction of the line reader, the Claude Code source stores a file's cursor before it hands out that file's events
  instead of after; `sync` commits both in one transaction
- 2026-12-07T18:26:34Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `3291fb7` as a full review.
  Returned `S1`, `S2`, `S3`, `S4`, `S5`, `S6`, `S7`, `P1`, `C1`, `C2`, `C3`, and `C4`. Blocking findings: `S1`, `S2`,
  `S3`, `S4`, `S5`, `S6`, `P1`, `C1`, `C2`, `C3`, `C4`. The findings are in
  `.reviews/0001-junie-source/review-2026-12-07T182634Z-openai-gpt-6.2-sol.md`. Verified the suites and the
  copied-session sync and doctor checks. Did not verify reconciliation on a real subagent session, a live write, or
  Postgres shipping.
- 2026-12-07T18:30:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `S1`, `S2`, `S3`, `S4`,
  `S5`, `S6` and `P1` of the review of 3291fb7 in cc78e1f, each accepted by the definition of the orchestrator. A file
  is read by the first sessions root that reaches it; lines end at the newline byte alone; a response needs an agent
  with a name and a kind, and an entry a model name; `doctor` reconciles sessions without a creation time or without
  `events.jsonl`, so its session count is now that of all session directories; `models priced` reads the Junie sessions
  of the extra homes; and the Claude Code source stores a cursor after its events again
- 2026-12-07T18:30:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted what `S2` changes outside
  Junie: `node:readline` also ended a line at U+2028 and U+2029, so the Claude Code source lost a record holding one
  raw. The shared reader and the count of a home's events now read it. A record already passed by a cursor is read only
  by a `backfill`. doctor's dedupe regression scan still reads with `node:readline`, as before this unit, and was left
  so
- 2026-12-07T18:30:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `C1` and `C2` in 2eb9dce and
  `C3` and `C4` in c27bab5, each accepted by the definition of the orchestrator. `C3` and `C4` were applied to the lines
  the unit added or changed, not to the older lines of the same files
- 2026-12-07T18:30:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the 8 tests of the fixes fail
  on 6c3ce28, before cc78e1f: 326 of 334 tests passed there. Changed one expected count of an earlier doctor test in
  cc78e1f, since a session without a creation time is now also counted as one without a summary
- 2026-12-07T18:30:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran the suites on the tree of
  c9e9f99, which differs from 37af288 only in the wrapping of the README: `npm test` passes 334 of 334, and so does
  `HOME=$(mktemp -d) npm test`. With HOME set to nothing, 333 pass and the same older `expandHomes` test fails. On a new
  copy of the sandbox's Junie sessions, 69 events matched `summary.json` per model, `junie sessions` and `models priced`
  passed, and a second sync recorded nothing
- 2026-12-07T18:30:09Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `S7`:
  requirement 12 asks for a comparison of totals, which is what was built. Seeing keys that shifted under unchanged
  totals would need `doctor` to compare positions with the stored events, which no requirement asks for. The spec names
  a rewritten file as a known limit; its sentence that the check shows it holds only where the totals change as well
- 2026-12-07T20:03:13Z [human] decided the proposed decline of `S7`: declined
- 2026-12-07T20:03:13Z [human] decided that each event takes the time of its own response line, `timestampMs`, instead
  of the start of its task, and that the spec is corrected to say so
- 2026-12-07T20:03:13Z [human] confirmed that a session with response events and no creation time in `summary.json` or
  `index.jsonl` is left unread until it has one
- 2026-12-07T20:03:13Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, corrected the spec after the approval,
  on the decisions above. Its context said no line of `events.jsonl` carries a time; every line of the 32 files with
  events on the desktop client and in the sandbox homes has a UTC `timestampMs`, all 1,430 response lines included.
  Requirement 5 now takes `ts` from the response line, a line without it is dropped and shows in `doctor`, and the
  decisions on the task start and the offset are replaced by one on the line time. Requirement 9 and a decision now
  state that a session without a creation time is left unread, and requirement 12 that `doctor` counts it. The decision
  on the key and the known limit on rewritten files now say that `doctor` shows a rewrite only when the totals change,
  as the decline of `S7` has it. The status stays `in-progress`
- 2026-12-07T20:08:17Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the spec as corrected in
  05b3c26, adding the tasks to the plan: in 693cbb4 each event takes its response line's `timestampMs`, a response line
  without a finite one is dropped, and `junieTs` is gone. Saw the 5 tests of the change fail on ed6b954, before it: 329
  of 334 tests passed there
- 2026-12-07T20:08:17Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, undid in 693cbb4 what `S4`,
  accepted by the definition of the orchestrator, had changed in part: requirement 12 as corrected says that a session
  left unread does not fail `doctor`, so such a session is no longer compared with its summary. Its response events are
  still counted
- 2026-12-07T20:08:17Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran the suites on the tree of
  693cbb4: `npm test` passes 334 of 334, and so does `HOME=$(mktemp -d) npm test`. With HOME set to nothing, 333 pass
  and the same older `expandHomes` test fails. On a new copy of the sandbox's Junie sessions, 69 events matched
  `summary.json` per model, each had the time of its own line, from 13:54:19.643Z to 13:57:14.871Z on 2026-12-07,
  `junie sessions` and `models priced` passed, and a second sync recorded nothing
- 2026-12-07T20:11:31Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `a03f4eb` as a delta review
  from `3291fb7`. Returned `S1`, `S8`, `C5`, and `C6`. Blocking findings: `S1`, `S8`, `C5`, `C6`. The findings are in
  `.reviews/0001-junie-source/review-2026-12-07T201131Z-openai-gpt-6.2-sol.md`. Verified the suites and the
  copied-session sync and doctor checks. Did not verify reconciliation on a real subagent session, concurrent writing by
  Junie, or Postgres shipping.
- 2026-12-07T20:13:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `S1`, `S8` and `C5` of the
  review of a03f4eb in 870ad5f and `C6` in 07ada8e, each accepted by the definition of the orchestrator. Files are told
  apart by device and inode; `doctor` fails a compared session that has a response line without a time, counts a session
  without a creation time as unread also when its lines have no time, and scans Claude Code transcripts with the shared
  line reader; and a home's Junie sessions are summarized to a count and model names, once for both checks. This
  replaces the earlier note that the dedupe scan still read with `node:readline`
- 2026-12-07T20:13:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the 5 tests of those findings
  fail on 2bbc8f9, before the fixes: 334 of 339 tests passed there
- 2026-12-07T20:13:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran the suites on the tree of
  07ada8e: `npm test` passes 339 of 339, and so does `HOME=$(mktemp -d) npm test`. With HOME set to nothing, 338 pass
  and the same older `expandHomes` test fails. On a new copy of the sandbox's Junie sessions, 69 events matched
  `summary.json` per model and had the time of their line, `junie sessions` and `models priced` passed, and a second
  sync recorded nothing
- 2026-12-07T20:15:27Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `d816475` as a delta review
  from `a03f4eb`. Returned `S1` and `S9`. Blocking findings: `S1`, `S9`. The findings are in
  `.reviews/0001-junie-source/review-2026-12-07T201527Z-openai-gpt-6.2-sol.md`. Verified the suites and the
  copied-session sync and doctor checks. Did not verify reconciliation on a real subagent session, concurrent writing by
  Junie, or Postgres shipping.
- 2026-12-07T20:26:55Z [human] decided the proposed decline of `S1`: declined
- 2026-12-07T20:26:55Z [human] decided the proposed decline of `S9`: declined
- 2026-12-07T20:26:55Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, recorded hard-linked session files as
  a known limit of the spec, on the human's decline of `S1` and `S9` of the review of d816475, and qualified requirement
  8's one resume point per file by it. The status stays `in-progress`
- 2026-12-07T20:45:01Z [OpenCode, llamacpp/inkling-2-mini] as the reviewer, reviewed the unit at `4c5824b` as a delta
  review from `d816475`. Returned no findings. Blocking findings: none. The findings are in
  `.reviews/0001-junie-source/review-2026-12-07T204358Z-llamacpp-inkling-2-mini.md`. Did not verify reconciliation on a
  real subagent session, concurrent writing by Junie, or Postgres shipping.
- 2026-12-07T20:46:08Z [human] set the unit to implemented, on the review at `4c5824b`. The status is `implemented`

## Amendments
