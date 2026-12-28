# Variant runs in a project of their own

## Approach

A new script, `agent/scripts/move-variants.mjs --from PROJECT --to PROJECT [--data-dir DIR] [--apply]`, selects the
variant usage in the local store, moves it on the server, and then moves it in the local store. The sync does not
change but for R12. Nothing under `server/` changes.

### What is selected

`agent/scripts/lib/variant-usage.mjs` is pure. It takes the events, labels and reads filed under the source or the
target, the two projects and the real path of the device's own home, and returns the records to move and the figures per
home.

* An extra home is a stored `home` that is neither null nor the own one. The own one is `homeOf({ home: null })` of
  `src/homes.js`. A variant home is an extra home whose parent directory is named `variants`
* A variant session is an extra home, harness and session id with at least one label, under the source or the target,
  whose `variant` is not null. The home is part of it
* An event is variant usage when its home is a variant home, or its home, harness and session are a variant session.
  Those under the source move
* A label under the source moves when its home is a variant home, or when its session is a variant session that has an
  event of variant usage under the source or the target. So a label stored later for a moved session moves, and one of
  a session without any stored event in a home that is no variant home stays, as R1 says it of sessions with events
* A read under the source moves when its harness and session id are those of an event of variant usage under the source
  or the target. It counts for the home of that event
* The figures of a home are its moved events, the sessions of those events, its labels, its reads and the cost of the
  events. The totals are the sums of the columns

### The order of the move

1. Parse the arguments with `parseArgs` of `node:util`, which refuses an unknown option, a missing value and a
   positional argument. A missing `--from` or `--to`, and any of these, prints the usage and exits with 2. `~` is
   expanded in both projects by `expandHome`, and nothing else is done to them
2. Refuse with exit 1 when `features.units` is disabled, by `disabledReason`, and when the two projects are the same
3. With `--apply`, make a `PostgresSink` and `ping` it, before anything else and also when nothing turns out to move.
   A failure prints that Postgres cannot be reached with the error's message, or its code where the message is empty,
   and exits with 1
4. Open `state.sqlite` read-only, select, and work out every rewrite of the archives in memory, so that an archive line
   that cannot be parsed stops the run here. Print the figures, the same in both modes. When nothing is selected, say
   that there is nothing to move and exit with 0
5. When a hash of an earlier form is in `archived`, refuse with exit 1, as `rewriteEvents` does
6. Without `--apply`, say that nothing was written and exit with 0
7. Move on the server, then write the archives, then the store in one SQLite transaction. Close the sink in a `finally`

The server comes before the local store because the selection is made from the local store: a run that stops anywhere is
completed by running it again, which selects the same records and finds part of the work done. The other way round, a
run that stopped between the two would leave the server behind with nothing left to select.

### On the server

`agent/scripts/lib/move-on-server.mjs` takes a sink, the events, labels and reads to move, and the target. Each
statement commits on its own, in batches of 500, in this order:

1. The labels under the target, by `sink.upsertLabels`, which works out the new keys. No event is under the target yet
   in a first run, so none changes its label
2. `UPDATE usage_event SET project`, joined to `unnest` of four arrays by harness, session, message and device, where
   the project `IS DISTINCT FROM` the target. The triggers of units 0027 and 0029 give each event its label under the
   target and move the sums of the scenarios
3. `UPDATE usage_read SET project` in the same way, by harness, session, call and device
4. `DELETE FROM usage_label` by the old keys, which no event names any more

At every point each event names a stored label, or none where it had none. No other column is written, so a value that
was corrected in Postgres stays, and `synced_at` stays too, as with `upsertHomes`. A queued event or read that is not on
the server yet has no row to update, and the move adds it (`S2` of the review of `7e274be`).

The planner tried this order in the throwaway Postgres of the tests, on made-up data of the size of the live move:
33,000 events, 594,000 scenario rows and 2,700 labels. The labels took 1.3 s, the events 4.5 s with a slowest batch of
75 ms, and the deletion 7 ms. No event named a missing label halfway or at the end, and the unit, variant and role of
every event were the same before, halfway and after. Rejected:

* Deleting the old labels on the server and leaving the rest to the sync, as the existing retag leaves it: until that
  sync the events would name labels that are gone, and it would write every column of 33,000 rows again
* One transaction for the whole move: it would hold the lock of the attribution for its whole length, and the syncs of
  other devices would run into their timeout

### In the local store

`agent/scripts/lib/move-in-store.mjs` works out the rewrites, and writes them when told to.

* A stored record is moved as `{ ...JSON.parse(payload), project: to }`, which keeps the order and the values of the
  other fields, so that a record read again is unchanged. Archive lines are written the same way
* Events and reads keep their keys. Their hashes in `archived` and `archived_read` are those of the moved records. Every
  archive line of a moved key that is under the source is moved, superseded lines too, by the key and not by the home,
  which an older line does not hold
* A label gets the key `labelKey` gives it under the target, by `UPDATE OR REPLACE`, so that a label that is there
  already does not stop the run after the server was moved. Every line in `labels/` whose `labelKey` is that of a moved
  label is moved, of which there can be several that differ in `logged_project`. `outbox_label_line` stays: its key
  holds the logged project, so a trace read again stores nothing
* `synced` stays as it is. The server has the move already, and what was queued stays queued

`rewriteEvents` finds and rewrites archive lines too. That part, and the count of the hashes of an earlier form, move to
`agent/scripts/lib/rewrite-archive.mjs`, by the kind of record, and both use it. `rewriteEvents` behaves as before.

### A read keeps its project

`ingest.js` gets `ingestRead({ raw, stored, device })`, which returns the read with the project of the stored one where
there is one. `LocalStore` gets `storedRead(key)`, as `storedEvent`. The sync uses both. It is under `features.reads`,
as every recording of a read is.

## Files

- `agent/scripts/move-variants.mjs`: new, the command
- `agent/scripts/lib/variant-usage.mjs`: new, what is variant usage, and the figures
- `agent/scripts/lib/move-on-server.mjs`: new, the move in Postgres
- `agent/scripts/lib/move-in-store.mjs`: new, the move in the store and the archives
- `agent/scripts/lib/rewrite-archive.mjs`: new, taken out of `rewrite-events.mjs`
- `agent/scripts/lib/rewrite-events.mjs`: uses it
- `agent/src/ingest.js`, `agent/src/local-store.js`, `agent/src/sync.js`: a read keeps its stored project
- `agent/src/record.js`, `agent/src/local-store.js`: the comments that say a stored label never changes
- `agent/test/reference.js`, `agent/test/scenario-sums.test.js`: the check of the sums, shared
- `agent/test/variant-usage.test.js`: new, the selection
- `agent/test/move-variants.test.js`: new, the command, the local store and the server
- `agent/test/reread.test.js`: a read that is read again
- `README.md`, `agent/scripts/README.md`: the documentation

## Tasks

### Preparation, with no change of behavior

- [x] Move `rewriteEvents`' reading and writing of archive files, and its count of the hashes of an earlier form, to
  `rewrite-archive.mjs`, by a record kind, with `scripts.test.js` unchanged and passing (R4)
- [x] Move `assertSumsEqualJoin` and the two queries it compares from `scenario-sums.test.js` to `reference.js` (R11)

### The failing tests

- [x] `variant-usage.test.js`, over plain records (R1, R7, R11):
    - Every event and label of a variant home moves, also in a session without a label that names a variant
    - In another extra home, a session with a label that names a variant moves whole, with its labels that name none,
      and a session beside it with no such label stays. The same session id under another harness or in another home
      stays
    - The own home stays, also when it lies in a directory named `variants`, and so does an event without a home, a home
      with `variants` higher up in its path, and a record of a third project
    - A read moves with its session, for an event that moves now and for one moved before
    - An event, a label and a read stored later for a moved session move, each alone
    - The figures per home and the totals
- [x] `move-variants.test.js`, the command as a process of its own on the area of `inProcessArea`, filled by `runSync`
  from Claude Code transcripts with reads and from traces, in a variant home, another extra home and the own home, with
  a throwaway Postgres where it is needed:
    - Without `--apply`, every row of the store, every archive file and every table of the server stay as they were, and
      the figures printed are those that `--apply` then prints (R6)
    - With `--apply`, comparing every record before and after, the project of the selected ones is the only difference
      in the store, and the counts, the costs and the sums of each kind of token are the same (R3)
    - A target of `~/x-variants` is stored expanded, and a name that is no path as it is (R2)
    - A second sync appends no archive line and stores no label, a backfill leaves every moved record under the target,
      and `importArchive` into a store whose `state.sqlite` was deleted gives every moved record under the target. One
      moved event has a superseded archive line without a home (R4)
    - On the server, after the move and one sync: events, labels and reads under the target, no moved label under the
      source, no event that names a missing label, the unit, variant and role of every event as before, and the sums by
      `assertSumsEqualJoin` with a scenario configured. The same with events, labels and reads still queued at the
      move. The rows of another device and of a third project stay as they were (R3, R5)
    - A cost corrected on the server alone stays after the move and the sync (R3)
    - A second run moves nothing and says so. After a later event, label and read of a moved session it moves these
      alone, and each event of the session has the label that `usage_event_label` gives (R5, R7)
    - A run after one that ended between the server and the store, made by calling the move on the server alone, ends as
      an uninterrupted one (R4, R5)
    - Each refusal exits with an error that names the cause and writes nothing: `features.units` disabled, the same
      project twice, also once with `~`, Postgres out of reach and no DSN with `--apply`, a hash of an earlier form. An
      unknown option and a missing project exit with 2 (R8)
    - The checks `projects are repo roots`, `unit traces`, `reads recorded` and `extra homes` of `doctor` pass before
      and after, for a target beside the source and for a name (R9)
- [x] `reread.test.js`: a stored read whose project was changed in the store and the archive keeps it in a backfill, and
  in a sync that reads it again at OpenCode's watermark. No archive line is appended, and a read not stored yet gets
  the derived project (R11, R12)
- [x] In `move-variants.test.js`: an archive line that cannot be parsed refuses the run and names its file and line, and
  a `--data-dir` without a store refuses too (R8)
- [x] Commit the tests. Only the new ones fail there

### The code

- [x] `ingestRead`, `storedRead` and their use in the sync (R12)
- [x] `variant-usage.mjs` (R1, R6, R7)
- [x] `move-in-store.mjs` (R3, R4)
- [x] `move-on-server.mjs` (R3, R5)
- [x] `move-variants.mjs`, in the order above, with a header like those of the scripts beside it (R2, R6, R7, R8)
- [x] Correct the comments in `record.js`, `local-store.js` and `sink-postgres.js` that say a stored label never
  changes, to name this one exception (R3)

### The documentation

- [x] `README.md`, a section "Moving variant runs to a project of their own" under "Units", after "`harness-usage
  units`" (R10):
    - What moves, that it needs `features.units`, one source project per run, and that the target is a text, shown by
      its last segment
    - The steps in order, with their commands: stop the timer, copy the data directory, dump the server as under
      "Backups", run without `--apply`, run with it, `harness-usage sync`, start the timer. A run that stopped is run
      again, and undoing a move is restoring the copy and the dump
    - The three cases outside the supported usage, and that among labels of one time the role shown may change
- [x] `README.md`, "Extra homes": an entry for the variant homes of one project, such as
  `{ "home": "~/.local/share/agentrite/example/variants/*", "project": "~/projects/example-variants" }`, before the
  entry with `*/variants/*`, since the first entry that names a home wins. It files them there from the first sync on.
  Changing an entry moves no stored event, which the command does (R10)
- [x] `README.md`, where it says that a stored event keeps its project, under "Commands" and "Extra homes": the same of
  a read. Where it says that a label never changes: the exception (R10, R12)
- [x] `agent/scripts/README.md`: the script in the table, that it moves labels and reads too and works on the server
  itself, with a link to the steps, and that a retag holds for reads (R10, R12)

### The findings of the review of `c078111`

- [x] Move the copying of the store's files from `backfill-dry-run.js` to `local-store.js`, with no change of behavior
  (S3). The number of events and reads one sync ships, named there too, went again with the refusal for a long queue
- [x] The failing tests of S1 to S6, and `usage_scenario` among the server tables a run without `--apply` is compared on
  (P1)
- [x] An archive that cannot be listed stops the run, and one that is absent is empty (S1). Superseded by the rule of
  the review of `7e274be`: either stops the run only where a record to move needs a line from it
- [x] The command reads a copy of the store, so that it writes nothing in the data directory until it moves (S3)
- [x] A label that was shipped keeps its `synced_at` (S4)
- [x] Before its first write the move on the server refuses when an event or read it would move is there under a third
  project, or an event that is not in the store names a label it would move, and it re-files rows under the source
  alone (S5, S6)
- [x] No one-character names, and no added line over 120 characters (C1, C2)
- [x] `README.md`: what `--from` holds, what a repeated run can change, and the new refusals (S7, C3)

### The findings of the review of `7e274be`

- [x] The failing tests of S1, S2, S4 and S8
- [x] A record to move without a line in its archive, also where the archive is absent or cannot be listed, refuses the
  run (S1)
- [x] `rewriteEvents` takes an archive it cannot list as empty again, as before the unit (S8)
- [x] The move on the server adds the moved events and reads that are queued in the store and not there yet, and leaves
  a row that is there as it is. The refusal for a long queue goes (S2)
- [x] A label under its new key is added with the `synced_at` of the old row, where there is one (S4)
- [x] `README.md`: the refusals as they are now

### The findings of the review of `fd4b03a`, and the fourth case outside the supported usage

- [x] The test context of the test of `S8` is named `context` (C4)
- [x] The test of a queued event that is on the server says that it holds of the command, not of a later sync (C5)
- [x] `README.md` and the header of `move-variants.mjs`: a sync before the move, which leaves nothing queued, and the
  fourth case the command does not define

### The findings of the review of `923e533`

- [x] The header of `move-variants.mjs` says that the store and the server have to agree, and where that is explained
  (P4)
- [x] `README.md` and that header: the sync before the move is repeated until it reports that there is nothing to send
  (C6)

`rewriteEvents` behaves as before, but that a line of the archive it cannot parse is reported with its file and line
(P2).

## Verification

- [x] `npm test` in `agent/` passes with none skipped
- [x] `npm run check-changes` passes
- [x] `git diff origin/master -- server` is empty
- [x] Neither the live installation nor its data is touched: the move itself is the human's, after the review

## Commit Points

- [x] This plan with its log entry
- [x] The preparation, with every test passing
- [x] The failing tests
- [x] A read keeps its stored project, with its tests passing
- [x] The command, with every test passing
- [x] The documentation
