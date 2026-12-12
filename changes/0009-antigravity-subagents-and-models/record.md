---
kind: feature
status: implemented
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
- 2026-12-12T17:09:48Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, checked the spec against what was
  implemented since its last revision, at the maintainer's request, and revised it with their decisions: a subagent is a
  run of its own with its type as the role, as unit 0012 asks of every event (requirements 1, 2 and 6), a subagent's
  event that moves under its root keeps its stored project and valuation (requirement 10), and the archive does not
  bring the old event back (requirement 11). Took in the evidence of two agy 1.5.30 conversations run for the check on
  the desktop client, one that started a subagent and one of two generations on a Claude model, which confirmed the
  format, and updated what is stored now to the six Claude events and two subagents the store holds. The status is
  `draft`
- 2026-12-12T17:13:31Z [Junie, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed the spec and record at bce44c7 as a
  delta from e5e0abb. Findings F3 and F7 to F15, in
  .reviews/0009-antigravity-subagents-and-models/spec-review-2026-12-12T171251Z-openai-gpt-6.2-sol.md. Did not
  independently check the Antigravity CLI observations, subscription, model menu and effort list, cache or subagent
  behavior, GPT or Orchestrator behavior, the dated catalogues, or the reported store contents and doctor result.
- 2026-12-12T17:22:09Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, revised the spec on the spec review
  of bce44c7, with the maintainer's decision to take F3 and F7 to F15: named the root in the check on a real copy (F3),
  let a malformed root or type count as absent, stated that there is no rollup and recorded a format in conversion as a
  known limit (F7), excepted a deleted conversation from requirement 11 (F8), corrected the pricing inputs, which hold
  no billing (F9), let the scenario rows of a moved event move with it (F10), required Postgres to be put right at the
  first ship that succeeds and recorded a store restored before it as a known limit (F11), extended the README
  requirement to the data model and the reading of the archive (F12), narrowed what is said of two subagents of one type
  (F13) and what doctor's check must show (F14), and required a test at the sink and a throwaway Postgres in the check
  on a real copy (F15). The status is `draft`
- 2026-12-12T17:25:37Z [Junie, openai/gpt-6.2-sol] as the spec-reviewer, reviewed the spec and record at 660e688 as a
  delta from bce44c7. Findings F11, F14, F16 and F17, in
  .reviews/0009-antigravity-subagents-and-models/spec-review-2026-12-12T172504Z-openai-gpt-6.2-sol.md. Did not
  independently verify the Antigravity CLI observations, the reported store contents or the dated price catalogues
- 2026-12-12T17:28:42Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, revised the spec on the spec review
  of 660e688, with the maintainer's decision to take F11, F14, F16 and F17: recorded a device without the change that
  reads a copy of the same conversation as outside the usage supported and as a known limit (F11), made the rate card of
  the six stored events depend on the price table of the first sync and took the evidence of requirements 7 and 9 from
  the stored events, since doctor's check counts per provider and model (F14), limited the known limit on a re-filed
  subagent to a renamed root (F16), and stated the freeze of the billing and of the scenario rows for a re-read with
  unchanged inputs, with reprice as the exception (F17). The status is `draft`
- 2026-12-12T17:34:06Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, rewrote the spec from scratch, on the
  maintainer's rejection of the previous one as too large for the problem, with their decisions: a subagent keeps its
  own conversation id as session and run, and only agent, role and is_sidechain change; the effort is removed from a
  Claude model's name; and there is no migration, the stored events being put right by one backfill at rollout after
  backfill --dry-run. Dropped every requirement, decision and limit that existed only for moving events, the findings of
  the earlier spec reviews on them included. Checked in the code and on a throwaway copy of the store that a re-read
  updates a stored event of each kind under its key and queues it for the ship, whose upsert updates every column
  outside the key. The status is `draft`
- 2026-12-12T17:38:10Z [Junie, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed the spec and record in full at
  8c84993. Findings F1 to F8, in
  .reviews/0009-antigravity-subagents-and-models/spec-review-2026-12-12T173706Z-openai-gpt-6.2-sol.md. Did not
  independently verify live Antigravity observations, the active price catalogue, the reported store contents or copy
  check, or a ship to a running Postgres server.
- 2026-12-12T17:43:32Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, revised the spec on the spec review
  of 8c84993, with the maintainer's decision to take F1 to F8: limited requirement 2 to the subagent fields, kept the
  effort rule for every model name agy writes and qualified the valuation a subagent keeps (F1), let an empty parent and
  a type that fails the shape check count as absent (F2), corrected the known limit on renamed entries (F3), dropped the
  statement that stored events stay as they are until the backfill and named the dry run in the README requirement (F4),
  named the overrides beside the price table (F5), recorded as accepted that the backfill prices the scenario rows of a
  renamed event again (F6), answered a conversation held by two homes (F7), and required tests that fail before the
  change, a backfill over built databases and a run of the reader on a copy of the real home (F8). Left out of F4 and F5
  what describes how the dry run and doctor count today, which the unit does not change. The status is `draft`
- 2026-12-12T17:46:15Z [Junie, openai/gpt-6.2-sol] as the spec-reviewer, reviewed the spec and record at 30a612a as a
  delta from 8c84993. Findings F2, F3, F4, F5 and F9, in
  .reviews/0009-antigravity-subagents-and-models/spec-review-2026-12-12T174549Z-openai-gpt-6.2-sol.md. Did not
  independently verify real agy behavior, the active price catalogue, the reported store counts or the maintainer’s copy
  check. The prior disposable SQLite and Postgres check used synthetic extractor output, not the proposed parser.
- 2026-12-12T17:53:15Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, revised the spec on the spec review
  of 30a612a, with the maintainer's decision to take its findings only as far as they need no growth of the spec: gave
  the parent one rule in requirement 1 and the checklist (F2), named a home in conversion as outside the usage supported
  (F3), reduced what the dry run must show to no new event (F4), attributed the unpriced events to the recorded store
  and dropped the promise that doctor names a deleted conversation's event (F5), and limited the repricing of scenario
  rows to scenarios that still resolve (F9). Left out of F4 the order of the rollout steps and that Postgres follows at
  the ship, and of F5 what holds when no rate card is found at the backfill, as the maintainer's rollout and existing
  behaviour. The status is `draft`
- 2026-12-12T17:54:41Z [human] approved the spec. The status is `approved`
- 2026-12-12T17:56:51Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against `344b39d`. The
  run on a copy of the real Antigravity home, of requirement 5, is set out there for the maintainer, since this
  sandbox's Antigravity home holds no conversation. The status stays `approved`
- 2026-12-12T17:57:13Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-12T17:57:58Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran `npm test` in `agent/` on
  2ca902e, the tests without the source change: 628 pass and 5 fail, namely the subagent's type as agent and role, the
  subagent with a missing or unfit type, the removal of the effort, the backfill over events stored before, and the run
  and role of an Antigravity subagent
- 2026-12-12T17:58:23Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, found the backfill test passing
  `LocalStore` its data directory in the wrong form, so that it wrote its three made-up events to the sandbox's
  `~/.local/share/harness-usage` and failed for that reason, not for the change. Removed that directory, which held
  nothing else, and fixed the test. `HOME=$(mktemp -d) npm test` on 47ce851, before the source change: 628 pass and 5
  fail, the five named above, the backfill one now reporting `changed=0 unchanged=3`
- 2026-12-12T17:59:03Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the plan. On the tree of
  623c95c, `npm test` in `agent/` and `HOME=$(mktemp -d) npm test` each report 633 pass and 0 fail, and
  `npm run check-changes` passes. The run on a copy of the real Antigravity home, of requirement 5, was not made, since
  this sandbox holds no conversation: it is left for the maintainer before rollout, as set out under Verification in
  `plan.md`, and so are the `backfill --dry-run` and the `backfill` on the live store, after the review
- 2026-12-12T18:02:02Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `c1cbcbf` as a full review.
  Returned `S1`, `P1` and `C1`. Blocking findings: `S1`, `C1`. The findings are in
  `.reviews/0009-antigravity-subagents-and-models/review-2026-12-12T180129Z-openai-gpt-6.2-sol.md`. Did not verify the
  run on a copy of the real Antigravity home.
- 2026-12-12T18:02:30Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, took `S1`, `P1` and `C1` of the
  review of c1cbcbf as accepted by the definition of the orchestrator, which accepts from round 2 the findings the
  implementer agrees with, and added a task for each to `plan.md`
- 2026-12-12T18:02:57Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `S1`, `P1` and `C1` in
  b477fcb: the README says which `parent_cascade_id` makes a subagent and that its `role` is empty without a usable
  `subagent_type`, the run on a copy of the real home in `plan.md` reads each event's fields from the copy's store, and
  the import in `runs.test.js` is wrapped. On the tree of b477fcb, `npm test` in `agent/` and
  `HOME=$(mktemp -d) npm test` each report 633 pass and 0 fail, and `npm run check-changes` passes. The commands of the
  new steps of `plan.md` ran on three made-up conversations in a temporary directory, not on a copy of the real home
- 2026-12-12T18:03:14Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, found that the re-wrap in b477fcb
  had collapsed the README from the Junie section's "Other fields" to the Antigravity one into one paragraph, which the
  suites and checks did not show. Restored the file and reapplied only the edits for `S1` in 0e242cc, so that the README
  differs from that of 623c95c only in the Antigravity "Other fields" and "A run and its role" items. On the tree of
  0e242cc, `npm test` in `agent/` and `HOME=$(mktemp -d) npm test` each report 633 pass and 0 fail, and
  `npm run check-changes` passes
- 2026-12-12T18:04:49Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `0aa5c52` as a delta review
  from `c1cbcbf`. Returned `C2`. Blocking findings: `C2`. The findings are in
  `.reviews/0009-antigravity-subagents-and-models/review-2026-12-12T180430Z-openai-gpt-6.2-sol.md`. Did not verify the
  run on a copy of the real Antigravity home.
- 2026-12-12T18:05:10Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, took `C2` of the review of 0aa5c52
  as accepted by the definition of the orchestrator, which accepts from round 2 the findings the implementer agrees
  with, and added a task for it to `plan.md`
- 2026-12-12T18:06:21Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `C2` in 0f25c56: the snippet
  of `plan.md` names no variable with one character, and ran as worded there on a made-up store of one event. On the
  tree of 0f25c56, the first `npm test` in `agent/` had one failure and `HOME=$(mktemp -d) npm test` 633 pass and 0
  fail, and 30 further runs of `npm test` passed. The failure compared two valuations whose `priced_at` differ by 1 ms,
  as the comparison of `agent/test/pricing.test.js` line 338 does when its two calls fall in two milliseconds. The unit
  changes neither that test nor the pricing, so it is left for the maintainer. `npm run check-changes` passes. No review
  has seen this fix
- 2026-12-12T18:07:11Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `faacb76` as a delta review
  from `0aa5c52`. Returned no findings. Blocking findings: none. The review is in
  `.reviews/0009-antigravity-subagents-and-models/review-2026-12-12T180654Z-openai-gpt-6.2-sol.md`. Did not verify the
  run on a copy of the real Antigravity home.
- 2026-12-12T18:10:46Z [human] set the unit to implemented, on the review at `faacb76`. The status is `implemented`

## Amendments

- 2026-12-12T18:16:44Z [Claude Code, anthropic/claude-fable-5-2] made the run on a copy of the real Antigravity home
  that requirement 5 asks for before rollout, which the reviews had not verified, on the desktop client from `master` at
  `7502580`: a sync without a ship of a copy of the device's 21 conversations, without the login, into an empty
  throwaway store recorded 337 events, and `doctor`'s checks `antigravity conversations` and "no unpriced billable
  events" passed on it. The four events of the two subagent conversations had `is_sidechain` true and `research` as
  `agent` and `role`, with their own conversation as `session_id` and `run`. The six Claude events were stored as
  `claude-sonnet-5-5` and priced by the table. The other 327 events had no agent, no role and `is_sidechain` false. The
  copy was deleted afterwards. Reason: the record held no entry of this run
