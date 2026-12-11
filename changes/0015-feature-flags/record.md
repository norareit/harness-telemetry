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
- 2026-12-11T11:22:53Z [Claude Code, anthropic/claude-fable-5-2] as the spec-reviewer, reviewed the spec in full:
  `spec.md` and `record.md` at `870d06a`, which `45e77d7` leaves unchanged. Findings: F1 to F8, in
  `.reviews/0015-feature-flags/spec-review-2026-12-11T112147Z-anthropic-claude-fable-5-2.md`. Could not check: how unit
  0150 of AgentRite treats a `harness-usage reads` that fails, that the configuration of the live installation holds no
  flag, and how long Claude Code keeps its transcripts

## Amendments
