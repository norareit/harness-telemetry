# 0020 The extra homes check counts the remainders of OpenCode 2

## Context

OpenCode 2 adds the usage of some requests, such as a session's title or a compaction, to the session and to no
message. Since bug 0014 (`changes/0014-opencode-usage-outside-messages/`) a sync records that usage as one further
event per session, the remainder, for the device's own database and for those of the extra homes. `doctor`'s "extra
homes" check gives the number of OpenCode events of each listed home, and reads the home's database the way the sync
does, so that a person can see what the sync collects from it. The spec review of unit 0019 found that the number
leaves the remainders out.

### Observed behavior

On master at `98542cd`, on 2026-12-12, with two synthetic homes in a temporary directory:

* A home with two OpenCode 2 sessions, each with one message, one of them with a rollup above its message. `sync`
  stored three events, the third a remainder, and the check said `2 opencode events`
* A home with one session that has usage in its rollup and no message. `sync` stored one event, and the check said
  `0 opencode events`

On the desktop client the same day, the databases of the twelve sandbox homes that have one held 69 remainders with
tokens. The check would leave out all of them, 22 in the home where it counts 479 events.

Only the number is wrong. The sync records the remainders, and the check passes and fails as it should.

### Expected behavior

The check's number of OpenCode events of a home is the number of events a sync into an empty store records from that
home's database: 3 and 1 for the homes above.

### Steps to reproduce

1. Make a home whose OpenCode 2 database holds a session with a rollup that exceeds the sum of its messages
2. List the home under `homes`, with a configuration and a data directory of their own, and run
   `harness-usage sync --no-ship`
3. Run `harness-usage doctor --only "extra homes"`, and compare its number of OpenCode events with the events stored

### Root cause

The function that reads a home's database for both the sync and the check returns the message events and the
remainders apart. The sync records both. Bug 0014 added the remainders to what the function returns and to the sync,
and the check still counts the message events alone.

### Fix

The check adds the remainders to its number, by the rule the sync follows for a remainder that is not stored yet: one
with tokens is an event, and one that is zero in every counter is not.

## Requirements

1. In the detail of "extra homes", the number of OpenCode events of a home is the number of its well-formed message
   events plus the number of its well-formed remainders that have tokens.
2. A session whose messages account for its whole rollup, or exceed it, adds nothing to the number beyond its messages.
3. Nothing else of the check changes: when it passes and fails, the wording of its detail and the numbers of the other
   harnesses. What a sync records is unchanged.
4. The README's entry for "extra homes" says that the OpenCode event count includes the remainders.
5. A regression test that touches no real home covers a home with a remainder beside messages, a home whose only event
   is a remainder, and a session without a remainder, each through the check. The first two fail without the fix. For
   each, the test holds the check's number against the events a sync into an empty store records from the same home.

## Decisions

* **Usage supported.** A person runs `doctor` by hand and reads the number to see that a listed home is read and
  roughly how much it holds. It is the number for an empty store, taken when `doctor` reads the home. It can differ
  from what is stored for the home, as when OpenCode has deleted a session since, and is not a reconciliation.
* **One number, not messages and remainders apart.** The number stands beside those of the other harnesses, which are
  events too. The device's own remainders are named apart in "opencode reconciliation", where the split explains a
  sum. Here it would explain nothing.
* **The threat model is unchanged.** The check already reads the remainders of a home, with the same rules for what is
  a file of the home and for what is well formed, and only leaves them out of its number.

## Non-goals

* The check for unlisted homes, which unit 0019 specifies with its own rule for what counts as an event. Neither unit
  needs the other to be built first
* A reconciliation of the homes' databases against their rollups, as "opencode reconciliation" does for the device's
  own
* The checklist for harness sources: no source changes. Of its items only 18, `doctor`, and 21, the README, are
  touched, by requirements 1 and 4

## Beyond the request

None
