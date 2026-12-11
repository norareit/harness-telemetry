---
kind: bug
status: draft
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

## Amendments
