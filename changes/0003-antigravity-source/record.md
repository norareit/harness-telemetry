---
kind: feature
status: approved
timestamp: 2026-12-04T12:32:05Z
---

# Read Antigravity CLI usage

## Log

- 2026-12-04T12:32:05Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec from `agy` 1.5.23's
  data on the desktop client, a single conversation. It holds open points to settle from conversations the maintainer
  runs before approval. The status is `draft`
- 2026-12-06T18:07:32Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, held the spec against
  `docs/harness-checklist.md` and added a section that names where each item is answered. Requirement 5's fallback time
  and requirement 8's watermark now give the same values on a re-read, and where `agy` keeps its login is a new open
  point. The status stays `draft`
- 2026-12-07T17:12:56Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, settled the open points from the
  conversations run on the desktop client and in the sandbox homes, and removed the section. The input tokens are taken
  as reported, since they exclude the cache reads, the key is the response id, the step comes from the generation's own
  step index, and a model call without token counters gives no event. Subagents and models other than Gemini move to
  unit 0009, and compaction and retention are known limits. The status stays `draft`
- 2026-12-07T17:19:30Z [human] approved the spec. The status is `approved`

## Amendments
