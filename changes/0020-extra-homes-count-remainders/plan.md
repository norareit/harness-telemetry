# The extra homes check counts the remainders of OpenCode 2

## Approach

The count the spec asks for exists in the tree. Unit 0019, built since the spec was written, added
`countHomeDatabaseEvents(dbPath)` to `agent/src/sources/opencode.js` for the check for unlisted homes. It reads the
database with `readHomeDatabase`, and returns the number of its well-formed message events plus the number of its
well-formed remainders for which `toRecord(remainder, null)` holds, which is the sync's rule for a remainder that is not
stored yet. `checkExtraHomes` in `agent/src/doctor.js` calls it instead of taking
`readHomeDatabase(dbPath).events.length`. No new function is needed, and nothing in `agent/src/sources/` changes.

`countHomeDatabaseEvents` throws as `readHomeDatabase` does, so a database that cannot be read still fails the check
with the same words. The call stays inside the existing `try`, after the existing `databaseInHome` test.

Tried while planning, on the tree at `0d06d2d` and then reverted: with three synthetic homes the check said 2, 0 and 2
before the change and 3, 1 and 2 after it, where the sync stored 3, 1 and 2 events. The existing suite passed with the
change.

### The regression tests

They go in `agent/test/opencode-remainder.test.js`, which has the builders `session`, `rollup`, `message` and `tokens`,
in a section of their own at the end. Each goes through the real commands against a `scratch()` area:

* A helper beside the tests takes the `context` and a database spec. It makes the home with the file's `homeDb`, and
  writes to the scratch area a configuration whose `homes` lists that home, whose only enabled source is `opencode`, and
  whose `sources.opencode.db` is a path in the scratch area where no file is. The sync reads no database of the device
  then, and ends with code 0
* It runs `sync --no-ship` into the empty store, takes the number of events from `readOutbox(work.dataDir).length`, runs
  `doctor --only "extra homes"`, asserts that both end with code 0, and returns the number of events stored and the
  number the check's output gives before `opencode events`
* The existing `sandbox` helper puts its database at the device's own path and not in a home, so the new helper stands
  beside it.
  The list of disabled sources, which both configurations need, becomes one constant of the file that both use

## Files

- `agent/test/opencode-remainder.test.js`: the helper and the three regression tests
- `agent/src/doctor.js`: the count in `checkExtraHomes`, and the import
- `README.md`: the entry for "extra homes" in the list of `doctor`'s checks

## Tasks

- [x] In `agent/test/opencode-remainder.test.js`, add the helper above and a test of a home with two sessions of one
  message each, one of them with a rollup above its message: the sync stores 3 events, and the check says the same
  number. It fails before the fix, with 2 (R1, R5)
- [x] Add a test of a home with one session that has usage in its rollup and no message: the sync stores 1 event, and
  the check says the same number. It fails before the fix, with 0 (R1, R5)
- [x] Add a test of a home with one session whose rollup equals its message and one whose message exceeds its rollup:
  the sync stores 2 events, and the check says the same number. It passes before the fix too (R2, R5)
- [x] In `checkExtraHomes` of `agent/src/doctor.js`, give `countHomeDatabaseEvents(dbPath)` as the number of OpenCode
  events, with the wording of the detail, the `try` and the problems as they are. Import it in place of
  `readHomeDatabase`, which `doctor.js` uses nowhere else, and wrap the import, which would pass 120 characters (R1, R2,
  R3)
- [x] In `README.md`, have the entry for "extra homes" say that the OpenCode event count includes the remainders, and
  change nothing else of what the entry says (R4)
- [x] Have the helper of the regression tests make its home with `homeDb`, so that the path of a home's database is not
  written again (review finding `C1`)
- [x] Have `homeDb` derive the directory of a home's database once, and use it to make the directory and to place
  `opencode.db` (review finding `C1`, still open after the delta review)

## Verification

- [x] At the commit of the tests, `npm test` in `agent/` fails in the first two new tests and in no other
- [x] At the commit of the fix, `npm test` in `agent/` passes, with the existing tests of "extra homes" in
  `agent/test/doctor.test.js` and those in `agent/test/unlisted-homes.test.js` unchanged (R3)
- [x] `git diff origin/master -- agent/src` shows a change in `agent/src/doctor.js` only, so that what a sync records is
  unchanged (R3)
- [x] `npm run check-changes` at the root passes

Nothing is run against the live installation or its data.

## Commit Points

- [x] `bugfix-0020`: the three regression tests, of which the first two fail
- [x] `bugfix-0020`: the count in `agent/src/doctor.js`, and the README
- [x] `bugfix-0020`: the helper reusing `homeDb`
- [x] `bugfix-0020`: the directory derived once in `homeDb`
