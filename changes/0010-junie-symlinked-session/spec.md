# A Junie session reached through a symlink keeps its keys

## Context

The Junie source of unit 0001 lists the session directories of a sessions root, follows a directory that is a
symlink, and reads a file reached by several paths once per run, under a path without a symlink where there is one.
Across runs, though, what it keeps depends on the path it listed. The session id is the name of the listed entry, and
the resume point of `events.jsonl` is kept under the listed path. While unit 0002 was being built, its implementer
found that the Codex source had kept its resume point the same way and fixed it there, and noted that the Junie source
still does. No Junie session reached through a symlink has been seen on the desktop client or in the sandbox homes;
the case arises when a sessions root, or a home's, holds a link to a session kept elsewhere, and that link is renamed
or replaced.

### Observed behavior

On master after unit 0001, on 2026-12-07, in a temporary directory: a session `session-261203-170829-abcd` kept outside
the sessions root, reached only through a symlink of the same name in the root, with one response. The first run gave
the event `session-261203-170829-abcd/0:0`. The link was then renamed to `session-261203-170829-zzzz` and one response
appended. The second run gave `session-261203-170829-zzzz/0:0` and `session-261203-170829-zzzz/370:0`, and the store
held two resume points, one under each listed path.

The first response is recorded twice, under two session ids, so its tokens and cost count twice. A link replaced by
one of the same name that leads to the same directory through another path keeps the listed path, and is not
affected.

### Expected behavior

A session's events and its resume point do not depend on which symlink reaches it. The second run above gives one
event, for the appended response, under the session id of the first run, and the store holds one resume point for the
file.

### Steps to reproduce

1. In a temporary directory, make a Junie session with one response outside a sessions root, and a symlink to it in
   the root with the session's own name
2. Sync with the root as Junie's sessions directory
3. Rename the symlink to another `session-` name, and append a response to the session's `events.jsonl`
4. Sync again, and compare the events and the stored resume points

### Root cause

`listSessions` gives each session the name of its listed entry as `sessionId` and the listed path of `events.jsonl` as
`eventsPath`. The reader passes `eventsPath` to the shared line reader, which keys the resume point by that path, and
keys the events by `sessionId`. Deduplication by file identity holds within one run only. A different listed name
gives a new path, so the stored resume point is not found and the file is read from its start, and a new session id,
so the keys of the responses already stored are new too.

### Fix

The session id and the resume point are taken from what the link leads to rather than from the link: the session id
is the name of the session directory as it really is, and the resume point is kept under the real path of
`events.jsonl`, as the Codex source keeps its own since unit 0002. `doctor`'s Junie check lists and names sessions with
the same function as the reader, and so follows.

## Requirements

1. A session reached through a symlink has as `session_id` the name of the directory the link leads to, whatever the
   link is named, when that name is of the form of a Junie session id, `session-` followed by more. When it is not,
   the link's own name is the session id, as before.
2. The resume point of a session's `events.jsonl` is kept under its real path, so that a run reaching the file by
   another path than the run before resumes from where that run stopped and reads only what was appended.
3. A session reached without a symlink keeps the session id and the resume point it has now, so that no event already
   stored gets a new key and no file already read is read again by the first sync after the fix.
4. `doctor`'s Junie check names a session by the same session id as the reader.
5. A regression test reproduces the steps above, renaming the link, and fails without the fix: the second run gives
   only the appended response, under the first run's session id, and the store holds one resume point for the file.
   A test covers a link replaced by one of another name that leads to the same directory through a second link.

## Decisions

* **The real directory's name, not the link's.** The session directory's name is the session id Junie gave it, and
  only a link can differ from it. The alternative, a session id from `index.jsonl` or `summary.json`, was rejected:
  three older sessions have no summary, and the index lists a session only after Junie writes it.
* **The real path, not the file's identity, keys the resume point.** That is the rule of the Codex source, and the
  hard-link case that keying by identity would also cover was declined for both sources as a known limit. An inode
  can be reused after a deletion, which identity keying would have to rule out.
* **A real directory with another name keeps the link's name.** A directory not named as a session is not one Junie
  wrote under that name, and the link's name is the only session id it has.
* **Events stored under a link's name before the fix are left as they are.** None is known to exist, since no
  symlinked session has been seen, and a repair would need a rule for which of two ids is right.

## Non-goals

* Hard-linked session files, which unit 0001 declares a known limit
* The resume points of the Claude Code and OpenCode sources
* Repairing events stored before the fix

## Harness checklist

The fix changes the Junie source of unit 0001 in items 4, 12, 16, 18 and 20 of `docs/harness-checklist.md`, and
leaves the others as unit 0001 answers them:

4. Identity: requirements 1 and 3
12. Incremental reading: requirement 2
16. Extra homes and untrusted input: the rules of unit 0001's requirement 11 hold for the real path, which must lie in
    the home as before
18. `doctor`: requirement 4
20. Tests and verification: requirement 5

## Beyond the request

None
