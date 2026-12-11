---
kind: bug
status: implemented
timestamp: 2026-12-11T01:35:40Z
---

# OpenCode 2 usage recorded outside its messages is counted

## Log

- 2026-12-11T01:36:45Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec of the failure of
  doctor's opencode reconciliation check for sessions OpenCode 2.4.5 created, at the human's request, after tracing the
  missing tokens to usage OpenCode 2.4.5 adds to the session rollup without a message row, read only, in the client's
  database and the installed OpenCode's code. The status stays `draft`
- 2026-12-11T16:13:44Z [Codex, openai/gpt-6] as the spec-reviewer, Reviewed spec.md and record.md fully at
  73146a0a8a6d38fa51edc9a022133864998f2a45. Findings F1 through F6 are in
  .reviews/0014-opencode-usage-outside-messages/spec-review-2026-12-11T161344Z-openai-gpt-6.md. Did not independently
  check the client database, configuration, OpenCode bundle or fork behavior. The record was the source for the request.
- 2026-12-11T16:23:03Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions on the
  findings of the spec review of `73146a0`, revised `spec.md`. `F1`, decided: a stored remainder is kept current down to
  zero in every counter, also where the messages come to exceed the rollup, and is never deleted, in requirements 1 and
  7 and a decision that rejects keeping it as last stored and deleting it. `F2`, decided: the model is read again on
  every sync and a remainder whose model moved is changed and priced again, in requirement 5 and a decision that rejects
  fixing the model at the first record. `F3`, decided: a session with no usable model records its remainder with a null
  provider and model, reported as unpriced, and a usable model is one whose id is non-empty text, in requirement 3.
  `F4`, decided: a session's messages and rollup are read in one read transaction, new requirement 14, and a transient
  gap from OpenCode writing them in separate transactions, which was not checked, is a limitation that the next sync
  corrects. `F5`, decided: a home's `session_v2` row also needs an integer `time_created` in range, an unreadable
  `model` falls back as requirement 3 says, and a forged id and one session in two homes take the event read last, as
  for messages, recorded as a limitation. `F6`, accepted: the Context and the Fix no longer say the check sums what
  extraction records, and the shared function of requirement 9 counts exactly the rows extraction turns into events, in
  the 1.x part too. Requirement 11 covers the new cases. The status stays `draft`
- 2026-12-11T16:35:07Z [Codex, openai/gpt-6] as the spec-reviewer, Reviewed spec.md and record.md as a delta from
  73146a0a8a6d38fa51edc9a022133864998f2a45 at d2c80d2ac08f56130651dac55527351522bcfa55. Findings F7 through F12 are in
  .reviews/0014-opencode-usage-outside-messages/spec-review-2026-12-11T163506Z-openai-gpt-6.md. Did not independently
  check the client database, configuration or installed OpenCode bundle. The record was the source for the request.
- 2026-12-11T16:38:54Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions on the
  findings of the delta spec review of `d2c80d2`, revised `spec.md`. `F7`, accepted: requirement 10 says a session whose
  rollup equals its messages' sum gets no new event, as requirement 1 does. `F8` and `F9`, accepted: requirement 5
  decides a new or changed remainder by the stored event, new only where none is stored and the remainder is not zero,
  changed only where its tokens or model differ, and values it as every event is at ingest, keeping its stored valuation
  when its provider, model and tokens are unchanged, with a decision on it. `F10`, accepted: requirement 8 also keeps a
  home's remainder event only when it passes the shape check every event of a home passes, a timestamp from 2000 to 2100
  included. `F11`, accepted: requirement 14 asks only that a session's messages and rollup come from one state of the
  database, and the decision leaves how to the plan. `F12`, accepted: requirement 3 reads the remainder's model by the
  rule a 2.x message's model is read by, unchanged by this unit, with a decision rejecting a stricter rule. Requirement
  11 covers the new cases. The status stays `draft`
- 2026-12-11T16:39:34Z [Codex, openai/gpt-6] as the spec-reviewer, Reviewed spec.md and record.md as a delta from
  d2c80d2ac08f56130651dac55527351522bcfa55 at bf82ac5a38dda7cee12382011a765eeddafd9965. Findings F13 and F14 are in
  .reviews/0014-opencode-usage-outside-messages/spec-review-2026-12-11T163933Z-openai-gpt-6.md. Did not independently
  check the client database, configuration or installed OpenCode bundle. The record was the source for the request.
- 2026-12-11T16:45:12Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions on the
  findings of the delta spec review of `bf82ac5`, revised `spec.md`. `F13`, accepted: requirement 5 records a changed
  remainder where its tokens, provider or model differ, the inputs its valuation follows. `F14`, accepted: the test of
  requirement 11 for messages and a rollup that grow by the same tokens records the new message and leaves the remainder
  event and its stored valuation unchanged, and the decision on what is stored says the same. The status stays `draft`
- 2026-12-11T16:45:33Z [Codex, openai/gpt-6] as the spec-reviewer, Reviewed spec.md and record.md as a delta from
  bf82ac5a38dda7cee12382011a765eeddafd9965 at b8bbff3fe9f6b81ec967ab503a91dbaf4470e21f. No new findings. The review is
  in .reviews/0014-opencode-usage-outside-messages/spec-review-2026-12-11T164533Z-openai-gpt-6.md. Did not independently
  check the client database, configuration or installed OpenCode bundle.
- 2026-12-11T16:46:39Z [human] approved the spec. The status is `approved`
- 2026-12-11T17:09:27Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote plan.md against the tree at
  669a19e, on the client's OpenCode 2.4.5 database read only for the schema of session_v2, the shape of its model and of
  the message ids, and the time of a full pass over the assistant rows. The remainder is read in one read transaction,
  recomputed for every session on each sync without a further bound, and recorded where it differs from the stored event
- 2026-12-11T18:29:20Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work from plan.md at
  f8c4121. The status is `in-progress`
- 2026-12-11T18:33:55Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added to plan.md before the fix:
  `sessionRemainders` takes the sums of `messageSums` as a parameter, so that `reconcile` parses the messages once, and
  `rolesOf` is exported for the test of one state. The regression test was seen to fail without the fix on the worktree
  of `1e54b95`, with only its own CLI test and helpers copied: the sync recorded no remainder event, so its first
  assertion failed. Its doctor assertion, which comes after, was not reached there
- 2026-12-11T18:34:37Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, removed the commit point of the
  README from plan.md: the README change went into the commit of the fix, `c94c127`, so no commit of its own exists. The
  suites on the final code tree, after the last code edit: `npm test` in `agent/` reported 591 tests, 591 pass, 0 fail,
  and again with `HOME` an empty temporary directory, 591 pass, 0 fail
- 2026-12-11T18:34:37Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, verified on a copy of the client's
  OpenCode database, made on the client on 2026-12-11 with node:sqlite's `backup()` from a read-only connection into a
  scratch directory outside the repository, with a scratch configuration (OpenCode the only enabled source, `billing`
  free as in the client's configuration, `pricing.catalogDb` the copy, no Postgres) and the checkout's
  `bin/harness-usage`. The copy was deleted afterwards. `sync --no-ship` recorded 10009 new events in 1.4 s. Each of the
  33 `session_v2` sessions with no `session` row had stored events summing to its rollup in all five counters (33 of 33
  matched), and 31 remainder events were stored. `doctor --only "opencode reconciliation"` passed: 1.x 401/401, 2.x
  434/434, 31 with a remainder of 149819 tokens (input 13245, output 9416, reasoning 0, cache read 127158, cache write
  0). A second `sync --no-ship` recorded 0 new and 0 changed and took 0.37 s, and `backfill --no-ship` recorded 0 new
  and 0 changed, with 9978 events kept at their stored valuation (the 31 remainders were not yielded again, as they
  equal the stored ones)
- 2026-12-11T18:43:23Z [Codex, openai/gpt-6] as the reviewer, reviewed the unit at `f795b2f` as a full review. Returned
  `S1`, `P1`, `P2`, `C1`, `C2`, `C3`, `C4` and `C5`. Blocking findings: `S1`, `C1`, `C2`, `C3`, `C4`. The findings are
  in `.reviews/0014-opencode-usage-outside-messages/review-2026-12-11T184323Z-openai-gpt-6.md`. Could not independently
  replay the reported client database verification because the copy was deleted.
- 2026-12-11T18:47:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on the review of `f795b2f`, fixed
  `S1`, `C1`, `C2`, `C3` and `C4`. `S1`: the CLI tests of growth, of the fall to equality, of the model change, of equal
  growth, of the raised rollup and of no model, and the extraction tests of the title, the converted session, the
  session with no remainder and the home's malformed rows, now assert the reconciliation check or `reconcile` as well.
  `C1`: `doctor`'s counter names are derived from `COUNTERS`, which is the one table. `C2`: `addEvent` is replaced by
  `withEvent`, which returns a new object. `C3`: the one-character names of the new code and tests are renamed. `C4`:
  the new lines over 120 characters are wrapped. `npm test` in `agent/` reported 591 pass, 0 fail, also with an empty
  `HOME`, on `ed1e09d`; the title shortening after it is checked by the next run
- 2026-12-11T18:47:28Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `C5`: the
  extraction of messages before the transaction is the existing incremental read that requirement 14 leaves unchanged,
  and a message committed between the two reads leaves the remainder too small until the next sync corrects it under
  requirements 5 and 7, the same transient gap the spec records as a limitation for OpenCode writing a message and its
  rollup in separate transactions
- 2026-12-11T18:47:28Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, no change for `P1` and `P2`, both
  non-blocking: the copy was deleted as it holds credentials, so its path cannot be restored, and its date and figures
  are logged; the regression test's early stop is already recorded accurately
- 2026-12-11T18:48:42Z [Codex, openai/gpt-6] as the reviewer, reviewed the unit at `871496a` as a delta review from
  `f795b2f`. Returned `P1`, `P2`, `P3` and `C5`. Blocking findings: none. The findings are in
  `.reviews/0014-opencode-usage-outside-messages/review-2026-12-11T184841Z-openai-gpt-6.md`. Could not independently
  replay the reported client database verification because the copy was deleted.
- 2026-12-11T19:29:25Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on the delta review of `871496a`,
  fixed `P3`: plan.md names `withEvent`, which returns new sums, in place of `addEvent`. `P1` and `P2` stay as answered
  in the entry above, and the proposed decline of `C5` stays open until the human decides it. No code changed
- 2026-12-11T19:29:46Z [human] decided the proposed decline of `C5`: declined
- 2026-12-11T19:29:46Z [human] set the unit to implemented, on the review at `871496a`. The status is `implemented`

## Amendments
