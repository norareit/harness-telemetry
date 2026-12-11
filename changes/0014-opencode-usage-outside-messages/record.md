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

## Amendments
