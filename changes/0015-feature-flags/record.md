---
kind: feature
status: implemented
timestamp: 2026-12-11T10:45:10Z
---

# 0015 Feature flags, with the recording of reads behind the first

## Log

- 2026-12-11T10:45:18Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, on the human's request to put the
  feature of unit 0012 behind a feature flag in a configuration of the device, as one of a list of flags each set to
  true or false, with doctor failing on a flag that is missing, wrote `spec.md`. Made it a feature, since the work needs
  decisions. Read the spec and the record of 0012, the specs of 0013 and 0014, the checklist for harness sources, and
  the agent's reading of the configuration, its sync, its doctor, its reads command and the reads of the Claude Code and
  OpenCode sources. Decided in the spec what the human left open: the flags are the object `features` of the device's
  configuration file and the flag is `reads`; it covers the recording of reads, `harness-usage reads` and the check of
  reads recorded, and not the run and the role of usage events; a flag without a boolean is disabled and the agent keeps
  running; recorded reads stay and queued ones are shipped; enabling again records what is still on disk. The spec
  answers the checklist. The status stays `draft`
- 2026-12-11T11:37:54Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed `spec.md` and `record.md`
  at `717a4f3` as a full review. Returned `F1` and `F2`. The findings are in
  `.reviews/0015-feature-flags/spec-review-2026-12-11T113706Z-google-gemini-4-neon.md`. Could not check AgentRite's unit
  0150 or the live installation's configuration file
- 2026-12-11T11:46:00Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, on the human's decisions on the two
  items of "Beyond the request", revised `spec.md`. `BTR1` is taken and is now requirement 13: `doctor`'s
  `feature flags` check also fails on a name under `features` that the agent does not expect, and names each. Carried
  through requirement 2, where such a name has no effect outside `doctor`, the pass condition of requirement 3, the
  README text of requirement 11, the tests of requirement 12 and the decisions. Settled what taking it raises: the
  example's comment is the key `//features` beside `features`, and no name under `features` is exempt from the check, so
  that the example passes it. `BTR2` is declined: a run of a time with the flag disabled keeps `reads_recorded` true
  with an empty `reads`, the limitation the spec already records, and the item stays as written. The human also
  confirmed, with no change to the spec, what the flag covers, that a missing flag is disabled outside `doctor`, that
  `harness-usage reads` refuses when disabled and that the example sets `reads` to `true`. The findings `F1` and `F2` of
  the spec review are not decided and not acted on. The status stays `draft`
- 2026-12-11T11:49:17Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, on the human's decisions on the
  findings of the spec review of `717a4f3`, revised `spec.md`. `F1`, accepted: the decision on enabling again no longer
  calls bug 0006 approved, and says what a re-read does to a stored event as `master` stands, with 0006 implemented: the
  event keeps its stored `project`, and every other field is taken from the read. `F2`, decided: with `reads` disabled
  `harness-usage reads` exits with status 1, the status it has when Postgres cannot be reached or no DSN is configured,
  which requirement 8 names, the README entry of requirement 11 states and the tests of requirement 12 cover, with
  status 2 and a status of its own recorded as rejected. Decided with it: where the flag is disabled and `--since` is
  not an ISO 8601 time, the command refuses for the disabled flag with status 1, in requirement 8 and the tests. The
  example's comment stays the key `//features` beside `features`, on which the human has no preference. The status stays
  `draft`
- 2026-12-11T11:52:52Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed `spec.md` and `record.md`
  at `a221c31` as a delta review from `717a4f3`. Verified `F1` and `F2` of `717a4f3` as corrected. Returned `F3`. The
  findings are in `.reviews/0015-feature-flags/spec-review-2026-12-11T115206Z-google-gemini-4-neon.md`. Could not check
  AgentRite's unit 0150 or the live installation's configuration file
- 2026-12-11T11:58:08Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, on the human's decisions on the
  finding of the delta spec review of `a221c31` and on a case left open, revised `spec.md`. `F3`, accepted: the decision
  on enabling again drops its list of the fields a re-read keeps, which was not true of `master`, and says only that a
  re-read does to a stored usage event what a `backfill` does to it as `master` stands, with bug 0006 implemented.
  Decided: with `reads` disabled and no `--since` given, `harness-usage reads` refuses for the disabled flag, with the
  same message and status 1, as for a `--since` that is not a time, while with the flag enabled a call without `--since`
  stays a usage error with status 2. Stated in requirement 8, carried into the decision on the status and added to the
  test of requirement 12. The status stays `draft`
- 2026-12-11T12:00:00Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed `spec.md` and `record.md`
  at `4a92dc4` as a delta review from `a221c31`. Verified `F3` of `a221c31` as corrected. Returned no findings. The
  review is in `.reviews/0015-feature-flags/spec-review-2026-12-11T115923Z-google-gemini-4-neon.md`. Could not check
  AgentRite's unit 0150 or the live installation's configuration file
- 2026-12-11T12:00:28Z [human] approved the spec. The status is `approved`
- 2026-12-11T12:03:46Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against the tree of the
  unit's branch at `c4e1be9`. The flags are read by a new pure module `features.js` from one list; a sync with `reads`
  disabled drops the reads it extracts and sets a marker in the local store before its extraction, and the first sync
  with the flag enabled that finds the marker reads every source again, as a backfill, and clears it once its extraction
  has run to the end; `harness-usage reads` refuses before it looks at `--since`; `doctor` gains the `feature flags`
  check and its `reads recorded` check follows the flag and the marker. The tests come first in a commit of their own,
  with the scratch configuration of the existing tests given `reads` `true`. Every requirement has a task. The status
  stays `approved`
- 2026-12-11T12:06:47Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the unit from `plan.md` in
  three commits: the tests, the code and the README. The new tests failed before the code (checked on the test commit,
  14 failing) and pass after it. On `291b530` the agent suite reported 555 passed and 0 failed, also with an empty
  `HOME`, and `npm run check-changes` passed. Fixed two counts of my own tests after the first run (four reads, not
  three, in the sync test) and made the example test accept the key `//features` as an array. Did not touch the live
  installation. Ticked every box of the plan, the status is `in-progress`
- 2026-12-11T12:10:44Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `6a8e684` as a full review.
  Returned `S1`, `S2`, `S3`, `P1`, `P2`, `C1` and `C2`. Blocking findings: `S1`, `S2`, `S3`, `C1`, `C2`. The findings
  are in `.reviews/0015-feature-flags/review-2026-12-11T121001Z-openai-gpt-6.2-sol.md`. The agent suite passed with 555
  tests, also with an empty HOME. Did not verify live Postgres or Grafana, AgentRite unit 0150 against this agent, or
  the live configuration
- 2026-12-11T12:11:43Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted by the definition of the
  orchestrator, not by a decision of the human, and fixed in `0ebb694`: `S2` (the option parser no longer rejects a
  `--since` of `reads` before the flag is held; tests for `-bad` and a bare `--since`, with status 1 when disabled and 2
  when enabled), `S3` (`features` is taken from the file as it holds it, so `__proto__` is named; the two new tests fail
  without the source change), `P1` (the unknown-name sync test compares stored events and read payloads), `C1` (the long
  lines are wrapped) and `C2` (one `flagValue` lookup for the reading of a flag and for the check). The suite reported
  557 passed and 0 failed on `0ebb694`, also with an empty `HOME`, and the change check passes
- 2026-12-11T12:11:43Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `S1`: R7 says
  the sync prices no stored event again, which holds for an event whose pricing inputs are unchanged, as `ingestEvent`
  keeps the stored valuation then. The reviewer's case changed the token count in the source itself, so the inputs
  changed, and the spec's decision says a re-read does to a stored event what a backfill does as master stands
- 2026-12-11T12:11:44Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `P2`:
  `featureEnabled` is a lookup by name with the one caller naming `reads`, and a membership test in it would add a check
  with no case that reaches it; the list drives `doctor`, which is the consumer that iterates over it
- 2026-12-11T12:26:40Z [human] decided the proposed decline of `S1`: declined. The sync that enables `reads` again is a
  backfill, and requirement 7 is to say that it prices no stored usage event again whose tokens are unchanged
- 2026-12-11T12:26:41Z [human] decided the proposed decline of `P2`: to be fixed. `featureEnabled` refuses a name that
  is not in `FEATURE_FLAGS`
- 2026-12-11T12:27:12Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, on the human's decision on finding
  `S1` of the review of `6a8e684`, corrected `spec.md` after the approval. Requirement 7 no longer says that the sync
  that enables `reads` again prices no stored usage event again: it prices again none whose pricing inputs, its
  provider, model and tokens, are unchanged, and an event whose tokens differ on that sync's read is corrected and
  priced again, as a `backfill` does. The decision on enabling again no longer leaves to the plan whether that sync
  reads the sources again in full: it does, as a `backfill`, since reads and usage come out of one pass behind shared
  cursors, with a pass of the reads alone considered and not taken, and what it does to a stored usage event is what a
  `backfill` does as `master` stands, with bug 0006 implemented and no list of fields. Requirement 7's phrase on
  `backfill` now names the command, since the sync is itself a re-read. Requirements 11 and 12 do not repeat the earlier
  wording and are unchanged. The status stays `in-progress`
- 2026-12-11T12:29:36Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, acted on the human's decisions on
  the proposed declines of the review of `6a8e684`. `S1` is declined: no code changes, since the sync already prices
  again only an event whose tokens differ, as the corrected requirement 7 says. `P2` is fixed in `d083ae6`:
  `featureEnabled` is false for a name that is not in `FEATURE_FLAGS`, with a test that fails without the change. The
  suite reported 558 passed and 0 failed on `d083ae6`
- 2026-12-11T12:32:04Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `44d5157` as a delta review
  from `6a8e684`. Returned `S2`, `S3`, `P3`, `C3` and `C4`. Blocking findings: `S2`, `S3`, `C3`. The findings are in
  `.reviews/0015-feature-flags/review-2026-12-11T123123Z-openai-gpt-6.2-sol.md`. The agent suite passed with 558 tests,
  also with an empty HOME. Did not verify live Postgres or Grafana, AgentRite unit 0150 against this agent, or the live
  configuration
- 2026-12-11T12:32:51Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted by the definition of the
  orchestrator, not by a decision of the human, and fixed in `4eed9d1`: `S2` (`reads` parses its arguments only after
  the flag is held, and strictly after it, so `--since --since 2026-11-01` is refused for the flag when disabled and a
  usage error when enabled), `S3` (`features` is kept out of the merge, so an object value under `__proto__` no longer
  throws), `P3` (the plan describes the loading and the new task), `C3` (one `withoutPricedAt` projection in the sync
  test) and `C4` (a configuration file holding `null` is read as an empty one again). The new CLI tests fail on the
  previous sources, apart from the case of the pre-existing strict parser. The suite reported 561 passed and 0 failed on
  `4eed9d1`, also with an empty `HOME`
- 2026-12-11T12:34:00Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `bae919b` as a delta review
  from `44d5157`. Returned no findings. Blocking findings: none. The review is in
  `.reviews/0015-feature-flags/review-2026-12-11T123336Z-openai-gpt-6.2-sol.md`. The agent suite passed with 561 tests,
  also with an empty HOME. Did not verify live Postgres or Grafana, AgentRite unit 0150 against this agent, or the live
  configuration
- 2026-12-11T12:35:49Z [human] set the unit to implemented, on the review at `bae919b`. The status is `implemented`

## Amendments
