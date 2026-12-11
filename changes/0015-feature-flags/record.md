---
kind: feature
status: draft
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

## Amendments
