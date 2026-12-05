# A re-read keeps the stored project

## Context

`backfill` ignores every cursor and watermark and reads the harnesses' files again from the start. It was meant to
be safe to run at any time: an event already stored keeps its cost under the freeze of plan 004, and the store and
Postgres are updated in place. In practice the maintainer no longer runs it, because each repair since the first
backfill came with the warning that a backfill would undo it. The scripts README says so for `retag-project.mjs`.

### Observed behavior

On 2026-12-05, a `backfill --no-ship` on a scratch copy of the desktop client's live data directory, with master's
code, changed the `project` of 47 events that were stored correctly:

* 28 OpenCode events in 4 sessions of 2026-10-02, stored as `~/projects/agent-kit`, became
  `~/projects/agent-kit/pointers/agentrite-roles`. The repository was renamed since, so the root rule of plans 008 and
  015 finds no repository above the recorded directory and falls back to the directory itself
* 8 Claude Code events of one session of 2026-10-19, stored as `~/projects/sherpa-onnx`, became `~/projects`
* 11 Claude Code events of one session of 2026-11-30, stored as `~/projects/desktop`, became `~/projects` (3) and
  `~/projects/harness-telemetry` (8)

The records of the last two sessions carry several working directories, and the stored project was set for the whole
session afterwards, by the per-session retag of plan 014. The backfill put back what the records say.

The same backfill also wrote 996 OpenCode events whose only difference was a `priced_at` key holding `null`, where the
stored payload, written before plan 004, had no such key. No value changed.

### Expected behavior

Reading an event again never changes its `project`. A backfill corrects what the harness reports, such as token
counts, and leaves alone what was decided about an event once it was stored.

### Steps to reproduce

1. Copy the live data directory to a scratch directory, and point `HARNESS_USAGE_DATA_DIR` at the copy
2. Run `harness-usage backfill --no-ship`
3. Compare the `project` of every event in the copy's outbox before and after

### Root cause

The project of an event is derived each time the event is read: from the recorded working directory, through the
repository-root rule as the disk is now, or from the configuration of an extra home. When the event is already stored,
the newly derived project replaces the stored one, like every other field. Two things make the two differ: the disk
changes (a repository is renamed or deleted), and a project is changed on purpose by the repair scripts, which write
the store and archive but cannot change what the harness's files record. Confirmed on the scratch copy above.

An ordinary `sync` does the same for each event it reads again: OpenCode's boundary row at the watermark, and a
transcript whose cursor is reset.

### Fix

When an event that is already stored is read again, it takes the stored project. The project is derived only for an
event that is not stored yet.

## Requirements

1. An event that is already stored keeps its stored `project` when it is read again, by `backfill` or by `sync`, for
   every harness and for the device's own files and extra homes alike.
2. An event that is not stored yet gets its project as today: the repository root of its working directory, or the
   `project` of its extra home.
3. Every other field of an event read again is taken from the read as today. A change in its tokens still updates the
   event and prices it again.
4. A `backfill --no-ship` on a scratch copy of the desktop client's live data directory changes the `project` of no
   event.
5. The scripts README no longer says that a backfill undoes `retag-project.mjs`, and the README says what a backfill
   keeps and what it corrects.
6. The unit suite has a test for Claude Code and one for OpenCode in which a stored event's project differs from the
   one its re-read would derive. Each fails before the fix and passes after it.

## Decisions

* **The stored project wins over a new derivation, in one place for every harness.** The rule is about the store,
  not about any harness, and the harnesses that are being added (units 0001 to 0003) get it without code of their
  own. Rejected: a rule in each source, as OpenCode's kept branch of plan 025 R2 is, which each new source would have
  to repeat.
* **Only `project`.** It is the one field the agent derives from the state of the device rather than reads from the
  harness, and the one the repair scripts change. `device` comes from the configuration, which `retag-device.mjs`
  exists to correct after the fact, so a device with a correct configuration derives the stored value again.
  `git_branch` is read from the harness, and OpenCode already keeps a stored branch it can no longer read.
* **A project is changed only by the repair scripts.** Changing the `project` of an extra home in the configuration
  files new events under the new name and leaves stored ones where they are, as a renamed repository does. Moving
  stored events is what `retag-project.mjs` and `reroot-project.mjs` are for. Rejected: re-deriving the project of
  stored events when the configuration changes, which would need the configuration a stored event was read under.

## Non-goals

* The 996 events that gain a `priced_at` key holding `null`. No value changes, and after one backfill their payload
  is stable.
* A repair of events whose project was already overwritten by an earlier backfill. None is known; the repair
  scripts move them if one turns up.
* What `backfill` does in Postgres beyond the events it re-reads, such as overwriting a fix made in Postgres alone,
  which the README already describes.

## Beyond the request

1. A `--dry-run` for `backfill` that reports what it would change, field by field, without writing. It costs a
   reporting path through the sync and tests. Without it, a backfill is tried first on a scratch copy of the data
   directory, as was done for this spec.
