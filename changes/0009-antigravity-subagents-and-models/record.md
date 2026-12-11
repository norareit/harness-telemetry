---
kind: feature
status: draft
timestamp: 2026-12-07T17:12:46Z
---

# Read Antigravity subagents and models other than Gemini

## Log

- 2026-12-07T17:12:56Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec, split from unit 0003
  at the maintainer's request, to be settled once they have a Gemini subscription. The status is `draft`
- 2026-12-11T00:35:52Z [Claude Code, anthropic/claude-opus-5-5] as the spec-reviewer, reviewed fully the spec and the
  record at e5e0abb, with evidence from two short agy runs on the desktop client, one on a Claude model and one that
  started a subagent. Findings F1 to F7, in
  .reviews/0009-antigravity-subagents-and-models/spec-review-2026-12-11T003519Z-anthropic-claude-opus-5-5.md. Not
  checked: how a Claude model counts cache reads, a subagent name beside its type, the Orchestrator models, and the
  price table's keys for the Claude models
- 2026-12-11T00:39:51Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, revised the spec on the spec review,
  with the maintainer's decision to take F1 to F7: took in the evidence of the review's agy runs and of a three-turn
  Claude conversation, settled the open items, filed a subagent under its root conversation, removed the effort from the
  model's name, required each generation once in the ledger, stated the usage supported and added the harness checklist.
  Added BTR1. The status is `draft`
- 2026-12-11T01:25:56Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, revised the spec at the maintainer's
  request that the unit also price the model agy names claude-sonnet-5-5-low, so that doctor's check of unpriced
  billable events passes again: recorded the four events stored now, added requirements 8 and 9 on the rate card of a
  name with an effort and on the stored events, decided how such a name resolves and that the first sync puts the stored
  events right, and added two known limits. The status is `draft`

## Amendments
