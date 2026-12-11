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

## Amendments
