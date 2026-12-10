---
kind: feature
status: draft
timestamp: 2026-12-10T12:44:13Z
---

# 0012 Record what a run reads and how it starts

## Log

- 2026-12-10T12:45:05Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's request, made in a
  session in AgentRite, to record what each run of Claude Code and OpenCode reads and what its first call takes, for
  AgentRite's release, as decided with the human there: every file read recorded as path and size without content, each
  read counted once by an estimate of 4 characters a token, a role per run, and `harness-usage reads` as the contract
  with AgentRite's unit 0150. Made it a feature, since the work needs decisions. Read the schema, the README, the
  checklist for harness sources, a Read result of a Claude Code transcript, a subagent's metadata and an OpenCode read
  part. Wrote `spec.md`, which answers the checklist. The status is `draft`
