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

## Amendments
