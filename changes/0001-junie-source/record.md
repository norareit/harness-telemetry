---
kind: feature
status: in-progress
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

## Amendments
