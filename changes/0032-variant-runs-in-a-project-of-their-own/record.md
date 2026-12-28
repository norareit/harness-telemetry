---
kind: feature
status: draft
timestamp: 2026-12-28T09:38:50Z
supersedes:
---

# Variant runs in a project of their own

## Log

- 2026-12-28T09:38:58Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who ran many variants of two units of one project to compare models and wants that usage, which now counts as
  work on the project, under a project of its own. The kind is a feature, since the move needs decisions: the home and
  the label say what a variant run is and not the branch, the labels and the reads move with the events, as an exception
  to the rule that a label never changes, and the target is a text and no repository root. The human decided that the
  labels move and allowed read-only counts on the outbox of the device, whose figures the context holds. Asked whether
  the unit covers one project or the variant homes of every project, the human answered yes, which the spec reads as the
  recommended one project per run. The spec has 1,654 words. The status is `draft`
- 2026-12-28T09:45:09Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, the human confirmed that the unit
  covers one source project per run, as the spec holds, so the spec stays as written. The spec has 1,654 words. The
  status stays `draft`
- 2026-12-28T10:05:37Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `a27086a`. Returned `F1`, `F2`, `F3`, `F4`, `F5`, `F6`, `F7` and `F8`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/spec-review-2026-12-28T100502Z-openai-gpt-6.3-astra.md`. Could
  not independently verify the live outbox figures, the distribution of sessions and branches in those runs or the prior
  conversation with the maintainer.
- 2026-12-28T10:09:04Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the spec
  review at `a27086a`, at the request of the human, who asked for its findings to be processed. Three are fixed in the
  wording. F3: R1 and R7 say that a session counts by what is stored and not by what one run moved, so that an event, a
  label or a read stored later for a session moved before moves on the next run. F7: the decision on the branch names
  the harnesses that store none, Junie and Antigravity, and no longer says that OpenCode stores none. F8: the context
  and the decision on the reads name the table of the files read most as what selects by a read's project. F1, F2, F4,
  F5 and F6 wait for the human's decision. The spec has 1,721 words, against 1,654. The status stays `draft`

## Amendments
