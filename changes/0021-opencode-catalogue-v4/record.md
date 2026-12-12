---
kind: bug
status: implemented
timestamp: 2026-12-12T16:31:20Z
---

# 0021 Read the price catalogue of OpenCode 2 under its new key

## Log

- 2026-12-12T16:31:20Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec at the human's request,
  after tracing unpriced events on the desktop client to the key of OpenCode's price catalogue, and confirming on a
  scratch copy that reading the new key is enough. The status is `draft`
- 2026-12-12T16:35:59Z [human] approved the spec. The status is `approved`
- 2026-12-12T16:37:39Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan against the tree at
  8b83011, on the unit's branch. The fix gets a plan since it takes tests in two files, a change to how the rows are
  read and a change to the README
- 2026-12-12T16:39:05Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-12T16:40:07Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, saw the new tests fail without the
  fix: on `45d496b`, the commit of the tests, `npm test` in `agent/` reported 600 passing and 25 failing. The 25 are
  tests this unit adds or changes. The 6 of them that have the v3 row alone fail at the assertion that the reason starts
  with the database and the key, and at none before it
- 2026-12-12T16:40:07Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, moved the existing tests that need
  some catalogue, and not one under a given key, from the v3 key to the v4 one: the five of an unusable `models.json`
  beside a catalogue, the one of a missing `models.json`, the one of an unusable catalogue without `models.json`, and
  the one without `catalogDbPath`
- 2026-12-12T16:40:07Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, ran on `5eb9e9a`: `npm test` in
  `agent/` (625 passing, the end-to-end tests of `cli.test.js` among them) and `npm run check-changes` (exit 0).
  `grep -rn "models-dev:v3" agent/src README.md` gives three places, each beside the v4 key
- 2026-12-12T16:40:07Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, loaded the prices with `loadPricing`
  of `5eb9e9a` from the OpenCode database of the desktop client, opened read-only: it read `models-dev:v4:catalog`, with
  10,963 models, a price for `openai/gpt-6.3-astra` and no ignored row. `doctor` was not run against the live data, and
  the live installation and its store were not touched. The events stored without a price stay so until the human
  updates the installation and runs `harness-usage reprice --unpriced-only`
- 2026-12-12T16:43:02Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `c27fb6f` as a full review.
  Returned `P1` and `C1`. Blocking findings: `C1`. The findings are in
  `.reviews/0021-opencode-catalogue-v4/review-2026-12-12T164241Z-openai-gpt-6.2-sol.md`. Did not verify the desktop
  catalogue count or the reported price for `openai/gpt-6.3-astra`.
- 2026-12-12T16:48:01Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, accepted `P1` and `C1` of the review
  of `c27fb6f`, and fixed both in `69b7c7c`. For `P1` the plan now has a task that accounts for the eight existing tests
  that were switched to the v4 key. The tests themselves stay on that key. For `C1` the tests that run once per key name
  their context, sources and pricing in full. Tests outside those loops keep the short names they had before the unit
- 2026-12-12T16:48:01Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, ran on `69b7c7c`: `npm test` in
  `agent/` (625 passing) and `npm run check-changes` (exit 0). Since `c27fb6f`, no file outside the unit's directory
  changed but `agent/test/pricing.test.js`
- 2026-12-12T16:49:39Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `9cda55a` as a delta review
  from `c27fb6f`. Returned `P2`. Blocking findings: none. The findings are in
  `.reviews/0021-opencode-catalogue-v4/review-2026-12-12T164922Z-openai-gpt-6.2-sol.md`. Did not verify the desktop
  catalogue count or the reported price for `openai/gpt-6.3-astra`.
- 2026-12-12T16:50:19Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, accepted `P2` of the review of
  `9cda55a` and fixed it: the two tasks under "Review fixes" in `plan.md` name the requirements they support, R1 for the
  tests switched to the v4 key and R4 for the names in the tests that run once per key. Only the documents of the unit
  changed, so the suite was not run again
- 2026-12-12T16:51:18Z [human] set the unit to implemented, on the review at `9cda55a`. The status is `implemented`

## Amendments
