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
- 2026-12-10T13:16:19Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decision, revised
  `spec.md`: runs, roles and the first call are recorded for all five harnesses, so that the harnesses can be compared,
  as Codex against OpenCode; reads stay those of the read tools of Claude Code and OpenCode; shell reads, Junie's reads
  and Antigravity's reads are non-goals; the contract gains `reads_recorded`. Checked the sandbox homes: Codex reads
  only through shell commands, and Junie's events name an opened file without its content or size. The status stays
  `draft`
- 2026-12-10T13:29:04Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `7a0e6ea` as a full spec review. Returned `F1` through `F10` in
  `.reviews/0012-record-what-a-run-reads/spec-review-2026-12-10T132754Z-openai-gpt-6.2-sol.md`. Did not independently
  check the live harness formats, retention or transcript counts, or the original AgentRite conversation
- 2026-12-10T13:46:47Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decisions in
  AgentRite's unit 0150, revised `spec.md`: the first call and the whole run follow a harness over time and do not
  compare harnesses, which the README and the dashboard say; a main session of Codex or Antigravity that AgentRite
  starts in a role has no role, as a recorded limitation. The findings of the spec review are not yet decided. The
  status stays `draft`
- 2026-12-10T21:36:19Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `2fed098` as a delta from `7a0e6ea`. Returned `F11` and `F12` in
  `.reviews/0012-record-what-a-run-reads/spec-review-2026-12-10T213552Z-openai-gpt-6.2-sol.md`. Did not check live
  first-call payloads, live role metadata or the original conversation
