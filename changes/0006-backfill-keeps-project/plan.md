# A re-read keeps the stored project

## Approach

The fix goes where every harness's events meet: the extraction loop of `agent/src/sync.js`, which today looks the
stored event up only inside `valueAtIngest`. The loop looks it up once, and a new pure module, `agent/src/ingest.js`,
turns a read event and the stored one into the event a re-read stores: the frozen or fresh valuation of plan 004, and
the stored `project` when there is a stored event. The sources keep deriving the project as today, so a new event is
unchanged (R2), and every other field still comes from the read (R3).

`backfill --dry-run` runs the same extraction pass, the same `ingestEvent` and the same `record()` as `backfill`, over a
throwaway copy of the store in a temporary directory, which is removed afterwards. The installation's data directory
is never opened, because opening a store creates its directories and runs its schema migrations (R7). A key read
twice is compared by its final payload with its initial one, and the counts of new, changed and unchanged are those
of each write, as `backfill` prints them.

To share the pass, two refactors come first, each without a change of behavior: `valueAtIngest` takes the stored event
instead of the store, and the source registry and the per-source loop move out of `runSync` into a module of their
own.

Presentation of the dry run, decided here:

* A new event prints `new <harness> <session_id> <message_id>`, the three parts of `eventKey` joined by a space
* A changed event prints `changed <harness> <session_id> <message_id>`, then one line per differing field,
  `  <field>: <stored> -> <next>`, each value as `JSON.stringify` writes it and a missing key as `(absent)`
* It ends with `backfill --dry-run [<device>] extracted { <source>=<n> … }  would record new=<n> changed=<n>
  unchanged=<n>`, then `  fields: <field>=<n> …` for each field that would change in at least one event, sorted by
  name, and `  nothing written`

A dry run takes no lock on the installation's store: it copies the database and its write-ahead log, and never opens
the original. The copy needs the two files to stay consistent while they are copied, which is why the usage decision
of the spec excludes runs that write to the data directory during a dry run.

## Files

- `agent/src/ingest.js`: new. `ingestEvent({ raw, stored, pricing, billing, device })` returns `{ event, frozen }`,
  the event a re-read stores
- `agent/src/extraction.js`: new. The `SOURCES` registry and `extractAll`, the per-source pass, moved from `sync.js`
- `agent/src/backfill-dry-run.js`: new. `fieldChanges(stored, event)` and `runBackfillDryRun()`
- `agent/src/sync.js`: uses `extractAll` and `ingestEvent`; comment on `changed` with `frozen` corrected
- `agent/src/valuation.js`: `valueAtIngest` takes `stored` instead of `store`
- `agent/src/pricing.js`: `loadConfiguredPricing`, the pricing of the configuration, for both paths
- `agent/src/cli.js`: `backfill --dry-run` dispatched to the dry run and printed; header comment and usage text
- `agent/test/reread.test.js`: new. The regression tests of R6 and the dry-run test of R7, through the CLI
- `agent/test/ingest.test.js`: new. Unit tests of `ingestEvent`
- `agent/test/backfill-dry-run.test.js`: new. Unit tests of `fieldChanges`
- `agent/test/valuation.test.js`: `valueAtIngest` called with the stored event
- `README.md`: what a backfill keeps and corrects, and `backfill --dry-run` under "Commands"
- `agent/scripts/README.md`: the paragraph that says a backfill undoes `retag-project.mjs`

## Tasks

- [x] In `agent/test/reread.test.js`, add a Claude Code test through the CLI (`scratch()` from `helpers.js`): sync a
  transcript with `r1` and `r2` whose `cwd` is `/p`, move both to project `/elsewhere` with `rewriteEvents` and
  `retagSessions` from `agent/scripts/lib/rewrite-events.mjs` (`apply: true`), then write the transcript again with
  `r1`'s output tokens changed and a new `r3`, and run `backfill --no-ship`. Assert that `r1` and `r2` keep
  `/elsewhere`, that `r1` has the new token count and a fresh `priced_at`, that `r3` has `/p`, and that the archive
  gained a line for `r1` and `r3` and none for `r2`. It fails before the fix (R1, R2, R3, R6)
- [x] In the same file, add an OpenCode test through the CLI: enable `opencode` in the scratch config with a database
  from `openCodeDb` (one session with `directory: "/oc"`, two assistant messages built with `ocData1`), sync, move the
  session to `/elsewhere` with `rewriteEvents`, then run `sync --no-ship`, which re-reads the boundary row at the
  watermark, and `backfill --no-ship`. Assert after each run that both events keep `/elsewhere`. It fails before the
  fix (R1, R6)
- [x] Add `agent/test/ingest.test.js`: with no stored event, `ingestEvent` keeps the read's project and prices
  afresh; with a stored event, it takes the stored `project`, also when that is `null`, and takes every other
  non-derived field from the read; with unchanged token counts it returns the stored valuation and `frozen: true`,
  with changed ones a fresh valuation and `frozen: false`; the event carries `device` (R1, R2, R3)
- [x] Commit the tests above
- [x] Refactor `valueAtIngest` in `agent/src/valuation.js` to take `stored`, the stored event or null, instead of
  `store`, and look the event up in `sync.js` with `store.storedEvent(eventKey(raw))`. Update its four tests in
  `agent/test/valuation.test.js` to pass `store.storedEvent(eventKey(ev))`, or `null` for the unstored case. No change
  of behavior
- [x] Move `SOURCES` and the per-source loop of `runSync` into `agent/src/extraction.js` as
  `extractAll({ store, config, full, transact, onEvent, onRead })`, which, for each enabled source, calls
  `transact(async () => …)` around the source's generator, passes each event to `onEvent(raw, billing)` and each read
  to `onRead(raw)`, and returns the events extracted per source. `runSync` passes
  `(work) => store.transactionAsync(work)` and handlers holding today's code. No change of behavior
- [x] Commit the refactors, after `npm test` in `agent/` passes but for the tests committed above
- [x] Add `agent/src/ingest.js` with `ingestEvent`: the valuation from `valueAtIngest({ stored, pricing, raw, billing
  })`, and `makeEvent({ ...raw, device, project: stored ? stored.project : raw.project, ...priced })`. Its comment
  gives the rule and why it sits here and not in a source: the project is derived only for an event not stored yet,
  and the repair scripts change it in the store (R1, R2, R3)
- [x] In `runSync`'s event handler, call `ingestEvent` with the stored event and pass its `event` to `store.record`.
  Take `priced_by` and `billing` for the unpriced report from the returned event. Replace "(project, branch)" in the
  comment on a `changed` with `frozen` true by the fields that can still move, branch and sidechain (R1)
- [x] In `agent/scripts/README.md`, replace the paragraph that says `retag-project.mjs` is undone by a backfill: a
  re-read, by `backfill` or `sync`, keeps the stored project of every event, so a retag holds (R5)
- [x] In `README.md`, after the command block of "Commands", add a paragraph on what a backfill keeps and what it
  corrects: it corrects what the harness reports, such as token counts, and prices an event again when they change;
  it keeps an event's valuation while its tokens are unchanged (plan 004) and always keeps its stored `project`, so
  that a retag or reroot, a renamed repository and a changed `homes` entry leave stored events where they are. Say
  the same of a `sync` that reads an event again (R5)
- [x] Commit the fix and its documentation, after `npm test` in `agent/` passes
- [x] In `agent/test/backfill-dry-run.test.js`, test `fieldChanges`: equal events give no change; a changed value
  gives the field with both values; a key the stored payload lacks gives the field with the stored side absent, and a
  key it has that the event lacks gives the next side absent (R7)
- [x] In `agent/test/reread.test.js`, add the dry-run test: seed `r1` and `r2` with a sync, move `r2` to
  `/elsewhere` with `rewriteEvents`, write the transcript with `r1`'s output tokens changed and a new `r3`, take a
  snapshot of every row of every table of `state.sqlite` and of the text of every file under `events/` and `reads/`,
  and run `backfill --dry-run`. Assert the snapshot is the same after it, that the output has `new claude-code sess1
  r3`, `changed claude-code sess1 r1` with an `output_tokens` line and no line for `r2`, and that it ends with
  `would record new=1 changed=1 unchanged=1`, a `fields:` line holding `output_tokens=1` and `nothing written`. Then
  run `backfill --no-ship` and assert it prints `recorded new=1 changed=1 unchanged=1` (R1, R7)
- [x] Commit the dry-run tests
- [x] Add `agent/src/backfill-dry-run.js`. `fieldChanges(stored, event)` compares `stored` with the event as
  `JSON.parse(JSON.stringify(orderFields(EVENT_KIND, event)))` over the keys of both, values compared by
  `JSON.stringify`, and returns `[{ field, stored, next }]` in field order, with `undefined` for a missing key.
  `runBackfillDryRun()` loads the config and its pricing with `loadConfiguredPricing`, copies `state.sqlite` and its
  write-ahead log into a temporary directory, opens a store there, resets the cursors and runs `extractAll` with
  `full: true`, a `transact` that just awaits the work and `onRead` doing nothing. Its `onEvent` calls `ingestEvent` and
  `record()`, counts the state of each write and keeps each key's payload from before the pass. At the end it
  compares each key's final payload with its initial one, counts the events in which each field differs, and removes
  the directory. It returns the device, the extracted counts, the write counts, the new keys, the changed keys with
  their changes and the field counts (R7)
- [x] In `agent/src/cli.js`, run `cmdBackfillDryRun` for `backfill` when `--dry-run` is given, printing the report as
  the Approach says. Add `backfill --dry-run` to the header comment and the usage text, `--dry-run` under a
  "backfill flags" heading of its own (R7)
- [x] In `README.md`, add `harness-usage backfill --dry-run` to the command block of "Commands", and say in the
  paragraph of the earlier task that it prints what a backfill would change, field by field, and writes nothing (R7)
- [x] Commit the dry run, after `npm test` in `agent/` passes
- [x] Rework the dry run after the review: a copy of the store instead of a rolled back transaction, per-key
  comparison, and tests with no data directory, with a store of an older schema and with a key read twice

## Verification

- [x] `npm test` in `agent/` passes at the last commit point, and the tests of the first and the dry-run test commit
  fail at those commits for the reason they test
- [x] `npm run check-changes` passes
- [ ] On the desktop client, the human copies the live data directory to a scratch directory, points
  `HARNESS_USAGE_DATA_DIR` at it, and runs `harness-usage backfill --dry-run` there and then `backfill --no-ship`:
  the dry run reports no `project` among the fields, and no event's `project` in the copy's outbox differs after the
  backfill. The live installation and its data are not touched before the review (R4)

## Commit Points

- [x] The regression tests and the `ingestEvent` tests, failing
- [x] The refactors of `valueAtIngest` and the extraction pass
- [x] The fix and its documentation
- [x] The dry-run tests, failing
- [x] The dry run, its usage text and documentation
