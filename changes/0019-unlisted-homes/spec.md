# 0019 Name the homes that hold events and are not listed

## Context

The agent reads a sandbox's home only when the device's configuration lists it under `homes`. A new sandbox gets a home
of its own beside the others, and nothing lists it. On 2026-12-12 three such homes on the desktop client held 2,328
events that were in neither the local store nor Postgres, the oldest six days old, and a fourth held 15 events from
November. They were found because a person missed them in the data.

`doctor`'s "extra homes" check reports on the homes the entries name, so it says nothing of a directory beside them. The
human wants `doctor` to name a home that holds data and is not in the configuration.

An entry ending in `*` would collect every new home, but files its events under the home directory's bare name unless
all of them share one project. A stored event keeps its `project`, also in a `backfill`, so a person has to choose the
project before the first sync that reads the home.

## Requirements

1. `doctor` has a check named `unlisted homes`, directly after "extra homes". It looks at the directories beside the
   listed homes: every directory whose parent is also the parent of a home the `homes` entries resolve to, whether or
   not that listed home exists. A symlink to a directory is not looked at, as `*` does not match one.
2. The check fails when one of those directories is an unlisted home: no entry resolves to it, and it holds at least one
   event that a sync would record if it were listed, from any harness whose source is enabled. The remainder a sync
   records for a session of OpenCode 2, usage that belongs to no message, is such an event. Input that a sync already
   reads, as the device's own or through a listed home, does not count, whichever path leads to it.
3. The detail of the failure names every unlisted home, all of them when there are several, each with its number of
   events per harness that has any. It names the configuration file and says to add each home to `homes` with its
   `project`, and that a stored event keeps the project it was first filed under.
4. The check passes when there is no unlisted home, and its detail then names the directories it looked in. A
   directory without events, such as the home of a sandbox that was only created, does not fail it and is not named.
5. The check is absent when `homes` is missing or empty.
6. The content of a directory the check looks at is untrusted, as a listed home's is: a file is read only when its
   real path lies in that directory and it is a regular file, and a record counts as an event only when the sync
   would accept it from a listed home. A file or directory that cannot be read does not end the check, and the events
   of the others are still counted.
7. The check changes nothing: it writes no event, no resume point and no configuration.
8. The check can be run alone with `doctor --only "unlisted homes"`, and the names, results and details of the other
   checks are unchanged.
9. The README's list of `doctor`'s checks describes the check, and its section on extra homes says that a new home
   beside a listed one is not read until it is listed and that this check names it.
10. Unit tests that touch no real home and pass with an empty `HOME` cover: an unlisted home with events of each
    harness; an unlisted home whose only event is the remainder of an OpenCode 2 session, which is named with that
    event; two unlisted homes, which are both named; a directory with no events; a disabled source, whose events do
    not count; an entry ending in `*`, beside which nothing is unlisted; the device's own home beside a listed one;
    a symlink to a directory; a file that leads outside its directory, which is not read; a file that cannot be read
    beside one that can; a listed home that does not exist, whose neighbors are still looked at; and the check left
    out without `homes`. A test through the command's entry point covers `doctor --only "unlisted homes"` failing.

## Decisions

- **The supported usage.** The human runs `doctor` by hand on a device whose homes are kept side by side in one or
  more directories, at least one of them listed, and adds the entry by hand. The requirements hold for the device
  `doctor` runs on. The threat model is that of a listed home: a sandbox may write anything inside its own home, and
  must not get `doctor` to read a file outside it. A sandbox can make its own home appear or not appear in the check,
  and that is not defended against.
- **Beside the listed homes, not in a fixed place.** The listed homes already say where homes are kept on this device.
  Rejected: a built-in path of AgentRite's, since the extra homes know nothing about AgentRite and the README says so;
  and a new key that names the directories to look in, which is one more thing to forget, as the entry itself was.
- **Events decide, not files.** A sandbox writes an empty database and empty directories before its first session, and
  some sessions hold no usage. Failing on those would ask for an entry that collects nothing. What a sync would record
  is the measure, and not what another check counts, so that the check fails exactly when listing the home would add
  something. It costs reading the unlisted homes in full, which are few, and none once they are listed.
- **It fails rather than notes.** `doctor` knows only passing and failing, and a note in a passing check is not seen.
  Events that are not collected are a defect of the configuration, as a missing flag is.
- **A check of its own, not a part of "extra homes".** "Extra homes" answers whether the listed homes are read in
  full, and its detail is long. The two fail for different reasons and are mended differently.
- **The project is not guessed.** A home's name is often that of its project, but not always: on the desktop client
  several homes belong to a project of another name. A wrong project stays on the events that are stored with it.
- **Limitations.** On a device that lists no home, the first home is not found. A home kept apart from every listed
  one is not found. An unlisted home none of whose files can be read is not named.

## Non-goals

- Adding a home to the configuration, or reading it before it is listed
- Changing what `homes` entries mean, `*` among them
- Events that were stored under a wrong project
- The checklist for harness sources: the unit neither adds nor changes a source, so its items do not apply

## Beyond the request

1. A way to mark a home as left out on purpose, such as `"ignore": true` on its entry, so that the check passes with
   it. It costs a new form of entry that every reader of `homes` must know. Without it, the check keeps failing for a
   home the human does not want collected, until it is listed or deleted. No home on the desktop client is in that
   position today.
2. The same finding in the output of `sync`, which the timer runs every five minutes. It costs reading the unlisted
   homes on every run, or remembering what was found, and its line lands in a journal that is seldom read. Without it,
   an unlisted home is found at the next `doctor`. Nothing is lost in between as long as the harness has not deleted
   its old files, since the first sync after listing a home reads its whole history.
