# 0019 Name the homes that hold events and are not listed

## Approach

A new module, `agent/src/unlisted-homes.js`, finds the unlisted homes and counts what a sync would record from each.
The `doctor` check `unlisted homes` in `agent/src/doctor.js` calls it and words the result.

Finding the directories to look at (R1):

* `expandHomes(config.homes)` gives the listed homes, whether they exist or not. The directories looked in are the
  distinct parents (`dirname`) of those homes, sorted
* The candidates are the entries of each parent that `readdirSync(..., { withFileTypes: true })` reports as
  directories, which leaves out a symlink to a directory as `*` does. A parent that cannot be listed gives no
  candidate and does not end the check (R6)
* A candidate whose real path equals the real path of a listed home is listed, and is dropped (R2). The others are
  sorted by path

Counting what a sync would record, without a second copy of the sync's rules (R2, R6):

* The module builds a configuration that is the device's own with every candidate appended to `homes` after the
  listed entries, as `{ home: <candidate> }`. `inputsFor(harness, augmented)` then gives the device's own input, the
  listed homes' inputs and the candidates' inputs, with the sync's own rules: an input of a home that is not really
  inside the home is left out, and an input whose real path equals that of an earlier one is left out, the device's
  own first and the listed entries before the candidates, since they come first in the configuration
* A registry in the module, keyed by harness, gives for one input the files a sync would read from it, each as
  `{ fileId, count }`, where `fileId` is the file's device and inode and `count()` reads the file the way the
  extractor reads it and resolves to the number of events a sync into an empty store records from it. The consumer
  iterates over the registry and names no harness
* For each enabled harness, every input is listed, in the order `inputsFor` gives. The ids of the files of the
  device's own input and of the listed homes' inputs are collected first. A candidate's file whose id is among them,
  or among those of a candidate earlier in path order, is not counted: input a sync already reads does not count,
  whichever path leads to it
* A listing that throws gives no files for that input, and a `count()` that rejects or throws counts 0 for that file.
  Neither ends the check (R6)
* A candidate is an unlisted home when its counts add up to at least one event. The module returns the directories
  looked in and, for each unlisted home, its count per harness that has any (R3, R4)

The registry's entries, each reusing the source's own listing and reading:

* `claude-code`: `listInput(input, listTranscripts)`, then `fileIdentity(path)` per transcript, and `countHomeEvents`
* `opencode`: the input's database when it is present, and for a home only when `databaseInHome(input.home, path)`
  holds. Its count is a new `countHomeDatabaseEvents(dbPath)` in `opencode.js`: the message events of
  `readHomeDatabase(dbPath)` plus its remainders for which `toRecord(remainder, null)` is true, which is the sync's
  rule for a remainder not stored yet, so that a session's remainder of OpenCode 2 counts (R2)
* `junie`: `readIndex(input.path, input.home)` and the source's per-input listing of sessions with an `events.jsonl`,
  exported, with `session.fileId`, counted by `summarizeHomeSession(session, await sessionMeta(session, index,
  input.home))`
* `codex`: `listInput(input, listRollouts, (rollout) => rollout.path)`, with `rollout.fileId`, counted by
  `summarizeHomeRollout(rollout.realPath)`, the path the extractor reads
* `antigravity`: the source's per-input listing of conversations, exported, with `fileId`, counted by a new exported
  `countConversationEvents({ conversationId, realPath })`, which `summarizeHome` uses too, so that one function
  says what an Antigravity event of a home is

Each of these already keeps only what is a regular file really inside its home, and applies `wellFormed`, for a
candidate as for a listed home (R6). The module reads, and writes nothing: no store, no key, no configuration (R7).

The check (R1 to R5, R8):

* It is registered in `CHECKS` directly after `extra homes`, and returns null when `config.homes` is missing or empty
* The enabled harnesses come from the context's flags (`ccEnabled`, `ocEnabled`, `jnEnabled`, `cxEnabled`,
  `agEnabled`), as for `extra homes`
* It fails with a detail of this form, every unlisted home in path order and its harnesses in the order of the checks
  of the sources, each harness with no events left out:
  `2 unlisted homes beside the listed ones: ~/sb/a (3 claude-code events, 1 opencode event); ~/sb/b (5 codex
  events). Add each to "homes" in <config file> with its "project": a stored event keeps the project it was first filed
  under`. The configuration file is `ctx.config._path`, or `CONFIG_PATH` when the configuration is the built-in one
* It passes with `no unlisted home beside the listed ones, looked in ~/sb, ~/other`, the directories looked in, or,
  where there is
  no directory to look in, with `no unlisted home: the entries resolve to no home to look beside`

The project of a home is not guessed and nothing is offered for it.

## Files

- `agent/src/unlisted-homes.js`: new. The directories looked in, the candidates, the registry of harnesses and the
  counts
- `agent/src/doctor.js`: the check `unlisted homes`, its registration after `extra homes`, and its detail
- `agent/src/sources/opencode.js`: `countHomeDatabaseEvents`
- `agent/src/sources/junie.js`: the per-input listing of sessions exported
- `agent/src/sources/antigravity.js`: the per-input listing of conversations exported, and `countConversationEvents`
  extracted from `summarizeHome`
- `agent/test/unlisted-homes.test.js`: new. The unit tests of R10, through the check's `run` with a hand-built context
- `agent/test/doctor.test.js`: the registry test, 29 checks, with `unlisted homes` directly after `extra homes`
- `agent/test/cli.test.js`: `doctor --only "unlisted homes"` failing through the entry point
- `README.md`: the entry in "`doctor` checks" and a paragraph in "Extra homes"

## Tasks

- [x] Extract `countConversationEvents({ conversationId, realPath })` from `summarizeHome` in
      `agent/src/sources/antigravity.js`, export it, and export the per-input listings of conversations
      (`conversationsOf`) and of Junie sessions with an `events.jsonl` (`sessionsOf` in `agent/src/sources/junie.js`),
      changing no behavior. `npm test` passes unchanged (R2, R6)
- [x] Write `agent/test/unlisted-homes.test.js`. Every fixture lives in a temporary directory, and the context's
      `config.sources` gives each harness's own root or database there, so that no test touches a real home or
      depends on `HOME`. The context has no `store`, so a check that touched one would throw (R7). Cases (R10):
    - [x] One listed home and, beside it, an unlisted home with one event of each of the five harnesses: the check
          fails, and its detail names the home with a count for each harness, the configuration file given as
          `_path`, the advice to add it to `homes` with its `project`, and that a stored event keeps its first
          project (R2, R3)
    - [x] An unlisted home whose only event is the remainder of an OpenCode 2 session, a session with usage in its
          rollup and no message, built with `openCodeDb` and `{ v2: true }`: the check fails and names the home with
          `1 opencode event` (R2, R3)
    - [x] Two unlisted homes: both are named, in path order (R3)
    - [x] An unlisted directory with no events, as a sandbox's home with empty `.claude/projects` and an OpenCode
          database without messages: the check passes, does not name it, and names the directory it looked in (R4)
    - [x] A disabled source: an unlisted home whose only events are Codex's, with `cxEnabled: false`, passes (R2)
    - [x] An entry ending in `*` beside a home with events: nothing is unlisted and the check passes (R1)
    - [x] The device's own home beside a listed one, the context's own roots lying in it: it is not named (R2)
    - [x] A symlink, beside the listed home, to a directory with events elsewhere: it is not named (R1)
    - [x] A file that leads outside its directory: an unlisted home whose only transcript is a symlink to a
          transcript outside it is not named, and one that holds such a link beside a transcript of its own is
          named with the count of its own alone (R6)
    - [x] A file that cannot be read beside one that can: an unlisted home with an unreadable transcript (mode
          `000`, skipped when running as root) and a readable Codex rollout is named with the rollout's events (R6)
    - [x] A listed home that does not exist: an unlisted home beside the path where it would be is named (R1)
    - [x] Without `homes`, and with `homes: []`, the check returns null (R5)
    - [x] A transcript of an unlisted home that is a hard link to one of a listed home does not count (R2)
    - [x] Entries that resolve to no home, as a `*` that matches nothing: the check passes and says so (R4)
    - [x] A database that cannot be read, beside a readable transcript: the home is named with the transcript's
          event. It covers R6 also where the test of the unreadable file is skipped (R6)
- [x] In `agent/test/doctor.test.js`, change the registry test to 29 checks with `unlisted homes` directly after
      `extra homes` (R1, R8)
- [x] In `agent/test/cli.test.js`, add a test that writes a configuration through `scratch()` with one listed home
      and an unlisted one with a transcript beside it, runs `doctor --only "unlisted homes"`, and asserts exit code
      1, the check's name and the unlisted home in the output, `0/1 checks passed`, no other check's name, the
      configuration file unchanged byte for byte, and no `watermark:` key and no event in the data directory (R7, R8)
- [x] Commit the tests (see Commit Points)
- [x] Add `countHomeDatabaseEvents(dbPath)` to `agent/src/sources/opencode.js` (R2)
- [x] Write `agent/src/unlisted-homes.js` as the approach describes: the directories looked in, the candidates, the
      augmented configuration, the registry of the five harnesses and the counts, returning
      `{ directories, homes: [{ home, events: { <harness>: <count> } }] }` with only homes that have an event and only
      harnesses with events (R1, R2, R4, R6, R7)
- [x] Add `checkUnlistedHomes` to `agent/src/doctor.js` and register it as `unlisted homes` directly after
      `extra homes`, with the detail of the approach for failing and passing (R1, R3, R4, R5, R8)
- [x] In `README.md`, under "`doctor` checks", add an entry for **unlisted homes** after **extra homes**: where it
      looks, that it fails naming each directory beside a listed home that holds events a sync would record and that
      no entry resolves to, with its events per harness, that it passes naming the directories it looked in, that a
      directory without events does not fail it, and that it is absent without `homes` (R9)
- [x] In `README.md`, under "Extra homes", add that a new home beside a listed one, such as the home of a new
      sandbox, is not read until it is listed, that `doctor`'s "unlisted homes" check names it, and that its
      `project` is to be chosen before the first sync that reads it, since a stored event keeps its project (R9)

## Review fixes

These replace the parts of the approach that they contradict: the candidates are no longer appended to one
configuration together, and no candidate's files are held against another's.

- [x] C1: export `subdirectories` and `realOrSame` from `agent/src/homes.js` and use them in
      `agent/src/unlisted-homes.js`, changing no behavior (R1, R2)
- [x] C3: give the fixtures and results of the new tests names longer than one character (standards)
- [x] S1, S2: add tests to `agent/test/unlisted-homes.test.js`: two unlisted homes that hard-link one transcript are
      both named. A Junie log that a listed home holds without a creation time counts for an unlisted home that sorts
      before the listed one, and not for one that sorts after it, as a sync gives a file to the first input that holds
      it (R2, R3)
- [x] S1, S2: judge each candidate on its own, appended alone to the configuration. A file of a candidate does not
      count when an earlier input of `inputsFor` holds it, or when a listed home's later input holds it and gives an
      event from it (R2, R3)
- [x] C2: replace the em dash of the failing detail, of its test and of the test file's header. The detail reads
      `...events). Add each to "homes" in <config file> ...` (R3, standards)
- [x] S4: add a test to `agent/test/unlisted-homes.test.js`: an unlisted home and two listed ones after it hard-link
      one Junie log, the first listed one without a creation time. The unlisted home is named (R2)
- [x] S4: whether a listed home after a candidate reads a file is decided by the first such home that holds it, as a
      sync gives the file to it, and not by any that holds it. This replaces that part of the S1, S2 task above (R2)

## Verification

- [x] `npm test` in `agent/` passes
- [x] `env HOME= node --no-warnings --test test/unlisted-homes.test.js` in `agent/` passes (R10)
- [x] `node --no-warnings --test test/cli.test.js` in `agent/` passes, the end-to-end tests
- [x] `npx agentrite wrap README.md changes/0019-unlisted-homes/*.md` leaves no line over 120 characters
- [x] `npm run check-changes` passes
- [x] Every requirement R1 to R10 is traced to a task above, and every task to a requirement

## Commit Points

- [x] `feature-0019 Export the per-input listings and count an Antigravity conversation once`: the refactor of the
      first task alone, with `npm test` passing
- [x] `feature-0019 Test the unlisted homes check`: `agent/test/unlisted-homes.test.js`, the registry test and the
      test through the entry point. These tests fail here, as the check does not exist yet; every other test passes
- [x] `feature-0019 Name the homes that hold events and are not listed`: `countHomeDatabaseEvents`,
      `agent/src/unlisted-homes.js` and the check, with `npm test` passing
- [x] `feature-0019 Describe the unlisted homes check in the README`: the two README changes
