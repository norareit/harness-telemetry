# 0015 Feature flags, with the recording of reads behind the first

## Approach

### The flags

A new pure module `agent/src/features.js` holds the one list of expected flags and everything that reads them:

* `FEATURE_FLAGS`, the array `["reads"]`. Nothing else in the agent names the list of flags
* `featureEnabled(config, name)`: true only when `config.features` is a plain object (not null, not an array) whose
  own property `name` is the boolean `true`. Every other case is false: `false`, absent, a value that is not a
  boolean, `features` absent, null, an array or any other non-object
* `checkFeatureFlags({ features, expected, path })`, returning `{ ok, detail }`. For each name of `expected`, in order,
  whose value is not a boolean, one part: `features.<name> is missing`, or `features.<name> holds <JSON of the value>,
  not a boolean`. Then, for each own key of `features` (when it is a plain object) that is not in `expected`, in the
  order of the file, whatever its value: `features.<name> is not a flag`. With any part it fails, its detail the parts
  joined by `; `, then `; set each flag to true or false, and remove each name that is not a flag, under "features"
  in <path>`. With none it passes, its detail each expected flag as `<name>=<value>`, joined by `, `
* `disabledReason(name, path)`: `the feature "<name>" is disabled; set features.<name> to true in <path> to enable it`

`config.js` gets no default for `features`. `loadConfig` keeps `features` out of `deepMerge`, which would lose a name
such as `__proto__` and throws on an object value of it, and copies it from the file as it holds it, so
`config.features` is what the file holds, or absent. A comment beside `DEFAULTS` says that `features` has no built-in
value on purpose (unit 0015). `harness-usage reads` parses its arguments only after it has held the flag, so that a
bad argument cannot pre-empt the refusal. `doctor`'s check and the reading of a flag both take the list
from `FEATURE_FLAGS`, so a later flag is one entry.

The configuration file named in the messages is `config._path`, and `CONFIG_PATH` where there is no file, as `doctor`'s
header does.

### The sync

`runSync` reads `featureEnabled(config, "reads")` once, at its start.

* **Disabled**: `onRead` drops the read: nothing goes to `store.recordRead`, so no read reaches the store, the archive
  or the outbox, from the device's own sources and the extra homes alike, since all of them reach `runSync` through
  the one `onRead` of `extractAll`. The sources are not changed: they still read the read calls, so the cursors,
  contexts and usage events are exactly those of a sync with the flag enabled. The shipping step is not changed, so a
  read already queued is shipped. The report holds `readsDisabled: true`
* **The marker**: a kv key `features:reads:missed`, exported from `sync.js` as `READS_MISSED_KEY`, holds the epoch
  seconds of the last sync that ran with the flag disabled. It does not start with `watermark:`, so `resetCursors`
  keeps it. A sync with the flag disabled sets it **before** its extraction, so that an extraction that commits some
  sources and then fails still leaves it set
* **Enabled again**: a sync with the flag enabled that finds the marker treats itself as a backfill, as the migration
  of unit 0012 does: `rereadAll` is `full || migrating || readsMissed`, the cursors are reset and every source reads
  everything again. Each read is stored once by its key, each event by its key, and `ingestEvent` keeps the stored
  valuation of an event whose pricing inputs are unchanged. The sync deletes the marker after its extraction has run
  to the end, beside the setting of the migration key, so an interrupted one leaves it and the next sync reads
  everything again. This covers a device whose flag was never enabled and one whose 0012 re-read ran with the flag
  disabled, since both have the marker
* `LocalStore` gains `deleteKV(key)`

`cmdSync` prints, in place of its line `  reads recorded new=… changed=… unchanged=…`, the line
`  reads not recorded: the feature flag "reads" is disabled` when `readsDisabled` is set.

### `harness-usage reads`

`cmdReads` loads the configuration first. With the flag disabled it prints `harness-usage reads: ` and
`disabledReason("reads", path)` to standard error, nothing to standard output, and exits with 1, before it looks at
`--since` and before it constructs a `PostgresSink`. With the flag enabled the rest is as today: no `--since` is the
usage error with status 2, a bad time status 2, and the `PostgresSink` gets the configuration already loaded. The
usage text's line of `reads` adds `(needs features.reads)`.

### `doctor`

* A check `feature flags`, second in the registry after `config file`, that returns
  `checkFeatureFlags({ features: ctx.config.features, expected: FEATURE_FLAGS, path: ctx.config._path || CONFIG_PATH })`.
  It always runs, also without a configuration file
* `checkReadsRecorded` returns null first when `featureEnabled(ctx.config, "reads")` is false. After its check of a
  first sync, when `ctx.store.getKV(READS_MISSED_KEY)` is not null, it passes with the detail
  `the last sync ran with features.reads disabled; reads are recorded from the next sync`, and holds no call

### Tests

The scratch configuration of `test/helpers.js` gains `features: { reads: true }`, and the context of the "reads
recorded" tests in `test/reads-contract.test.js` gains `config: { features: { reads: true } }`, so that the tests of
unit 0012 keep running with the flag enabled (R4). A test that needs `features` absent writes the configuration that
`writeConfig` returned back to the file without the key.

The tests of a sync that ships run in-process, in a new file whose top sets `HARNESS_USAGE_CONFIG` and
`HARNESS_USAGE_DATA_DIR` to a scratch directory before it imports `sync.js` dynamically, since `config.js` reads them
at import. Shipping is faked with `mock.method` of `node:test` on `PostgresSink.prototype`'s `upsert`,
`upsertScenarios` and `upsertReads`, with a DSN that is never connected to.

## Files

- `agent/src/features.js` (new): the list of flags, `featureEnabled`, `checkFeatureFlags`, `disabledReason`
- `agent/src/config.js`: the comment that `features` has no default, and `features` kept out of the merge
- `agent/src/local-store.js`: `deleteKV`
- `agent/src/sync.js`: the flag, `READS_MISSED_KEY`, the re-read on enabling, `readsDisabled` in the report
- `agent/src/cli.js`: `cmdSync`'s line, `cmdReads`' refusal and its order, the usage text
- `agent/src/doctor.js`: the `feature flags` check, the "reads recorded" check following the flag
- `agent/config.example.json`: `//features` and `features`
- `agent/test/helpers.js`: `features: { reads: true }` in the scratch defaults
- `agent/test/features.test.js` (new): the pure functions and the example configuration
- `agent/test/features-sync.test.js` (new): the syncs in-process, with shipping faked
- `agent/test/features-cli.test.js` (new): the command line through `scratch().run`
- `agent/test/doctor.test.js`: `CHECK_NAMES` at 28, with `feature flags` second
- `agent/test/reads-contract.test.js`: the flag in the "reads recorded" context, and the tests of that check with the
  flag
- `agent/test/local-store.test.js`: `deleteKV`
- `README.md`: the section on feature flags, and "Runs and reads", `harness-usage reads`, "Commands" and the `doctor`
  checks

## Tasks

### Tests, written first

- [x] In `agent/test/helpers.js`, add `features: { reads: true }` to the defaults of `scratch()`. In
  `agent/test/reads-contract.test.js`, give the context of `doctorScratch` `config: { features: { reads: true } }`.
  Both pass on the current code (R4)
- [x] In `agent/test/features.test.js`, cover `featureEnabled(config, "reads")`: true for `true`; false for `false`,
  missing, `"true"`, `1`, `null`, `features` absent, `features` a string, an array and null (R2, R12)
- [x] In the same file, cover `checkFeatureFlags` with `expected` `["reads"]` and a path: passing with `reads` `true`
  and with `false`, the detail `reads=true` and `reads=false`; failing with `reads` missing, with `"true"` (the detail
  holds `"true"`), with `features` absent and not an object, each naming `features.reads`, the path and `"features"`;
  with `expected` `["reads", "other"]` and both missing, naming both; with all flags set beside one name and beside
  two names not expected, failing and naming each; with `reads` missing and a name not expected, naming both in one
  detail; and with a comment key `//reads` under `features`, naming it (R3, R13, R12)
- [x] In the same file, read `agent/config.example.json`, and assert that `checkFeatureFlags` on its `features` with
  `FEATURE_FLAGS` passes, that its `features` holds `reads: true` and nothing else, and that `//features` is a key of
  its top level (R11, R12)
- [x] In the same file, cover `disabledReason("reads", "/x/config.json")`: it names `features.reads` and the path
  (R8)
- [x] In `agent/test/local-store.test.js`, cover `deleteKV`: a key set and deleted reads back as null, and deleting an
  absent key is harmless (R7)
- [x] In `agent/test/features-sync.test.js`, with a Claude Code transcript holding usage events of two runs with
  roles and two read calls with their results, an OpenCode 1.x database holding a read part, and an extra home with a
  transcript holding a read: a sync with `reads` `false` records the usage events with their run and role, and no read
  in `outbox_read` or under `reads/`. The same input synced with `reads` `true` in a second data directory gives the
  same event keys with the same tokens, cost, run and role (R5, R12)
- [x] In the same file, continuing: a further read call and a usage event appended while the flag is disabled and
  synced, then a sync with `reads` `true`: every read of the device's transcript, the database and the home is
  recorded once, each in the archive once, no event key twice, the stored `priced_at` and `cost_usd` of every earlier
  event unchanged and the report's `frozen` counting them; then a sync after it records no read (`reads.new` 0) and
  the marker is gone (R7, R12)
- [x] In the same file, a sync with a name `readz` under `features` beside `reads` `true` gives the same report counts
  and stored events and reads as one without it (R2, R12)
- [x] In the same file, with a read recorded and not shipped, then `reads` set to `false` and a DSN set, with
  `upsert`, `upsertScenarios` and `upsertReads` of `PostgresSink.prototype` mocked: the sync calls `upsertReads` with
  that read and the outbox marks it synced (R6, R12)
- [x] In `agent/test/reads-contract.test.js`, cover the "reads recorded" check: null with `features.reads` `false` and
  with `features` absent; with the flag enabled, the marker set and a read call in the transcript not recorded, it
  passes with the note of the next sync and the detail names no call id (R9, R12)
- [x] In `agent/test/doctor.test.js`, make the registry test expect 28 checks with `feature flags` at index 1 (R3)
- [x] In `agent/test/features-cli.test.js`, through `scratch().run`: `sync --no-ship` with `reads` `false` prints the
  line of the disabled flag and no `reads recorded` line; `reads` with `reads` `false` and `--since 2026-11-01`, with
  `--since 2026-02-30` and with no `--since`, each exits with 1, with standard output empty and the same standard error
  naming `features.reads` and the configuration file, also with a DSN of `postgres://u:p@127.0.0.1:1/db` set, whose
  standard error holds no error of a connection; `reads` with
  `reads` `true` and no `--since` still exits with 2; `doctor --only "feature flags"` with `features` removed from the
  file exits with 1 and names `features.reads` (R8, R10, R3, R12)
- [x] Run `npm test` in `agent/`: the new tests fail and every other test passes

### Code

- [x] Write `agent/src/features.js` as the Approach describes, and add the comment on `features` to `config.js` (R1,
  R2, R3, R13)
- [x] Add `deleteKV(key)` to `LocalStore` (R7)
- [x] In `agent/src/sync.js`, read the flag, export `READS_MISSED_KEY`, set it before extraction when disabled, drop
  reads in `onRead` when disabled, add the marker to `rereadAll` when enabled, delete it after a completed extraction,
  and set `report.readsDisabled` (R5, R6, R7)
- [x] In `agent/src/cli.js`, print the line of the disabled flag in `cmdSync`, refuse in `cmdReads` before `--since`
  is looked at, pass the loaded configuration to `PostgresSink`, and add `(needs features.reads)` to the usage text
  (R8, R10)
- [x] In `agent/src/doctor.js`, add the `feature flags` check after `config file`, and make `checkReadsRecorded`
  follow the flag and pass with the note while the marker is set (R3, R9, R13)
- [x] In `agent/config.example.json`, add `//features` and `features` after `project` and before `//scenarios`: the
  comment says that `features` holds the feature flags, that every flag `doctor` names must be set to `true` or
  `false`, that a name under `features` that is not a flag fails `doctor`, and that `reads` turns on the recording of
  what Claude Code and OpenCode read, `harness-usage reads` and the "reads recorded" check (R11)
- [x] Run `npm test` in `agent/`: every test passes
- [x] Found needed during the review: keep `features` out of the merge in `config.js` and parse the arguments of
  `reads` after the flag is held, with tests in `agent/test/features-cli.test.js` for an unknown name with an object
  value, a configuration holding `null`, a `--since` that takes the next option and a malformed first `--since` with
  the flag enabled (R2, R8, R13)

### Documentation

- [x] In `README.md`, add a section `### Feature flags` under `## Agent`, after "Install on a device": the key
  `features` of the device's configuration file and its shape, as an example; that the agent has no built-in value
  for a flag, and a flag without a boolean is disabled and fails `doctor`'s `feature flags` check; that a name under
  `features` the agent does not expect fails that check and has no other effect, a comment key inside `features`
  among them, so a comment goes beside it as `//features`; the flag `reads`, which covers the recording of reads in a
  sync, `harness-usage reads` and the "reads recorded" check, and does not cover the run and role of usage events, the
  view of runs or the dashboard; that disabling it removes no recorded read, ships the reads already queued and leaves
  `restore-archive` and `compact-archive` as they are; that the first sync after enabling it again reads every source
  again, as a backfill, and records the reads still on disk, while a read whose transcript was pruned meanwhile, as
  Claude Code does after about 30 days, is lost; and that a configuration written before this version needs
  `features` added, without which reads are not recorded and `doctor` fails (R11)
- [x] In "Runs and reads", say that reads are recorded only with `features.reads` `true`, with a link to the section,
  and that runs and roles are recorded whatever it says. In `harness-usage reads`, say that with the flag disabled the
  command prints the reason to standard error, nothing to standard output, and exits with 1, whatever `--since` holds
  and without it. In "Commands", mark the `reads` line as needing the flag. In the `doctor` checks, add
  **feature flags** after **config file / device name / data dir**, and say of **reads recorded** that it is absent
  with the flag disabled and passes with a note after a sync that ran with it disabled (R11)
- [x] Run `npx agentrite wrap README.md`

## Verification

- [x] `npm test` in `agent/` passes, and with `HOME` set to an empty directory too
- [x] `npm run check-changes` at the root passes
- [x] Every requirement R1 to R13 has a task, and every task names its requirements
- [x] `git grep -n '"reads"' agent/src` shows the flag named only by the callers of `featureEnabled` and
  `disabledReason` and by `FEATURE_FLAGS`

## Commit Points

- [x] `feature-0015 Add the tests of the feature flags`: the test tasks, with the new tests failing
- [x] `feature-0015 Put the recording of reads behind the flag reads`: the code tasks and the example configuration
- [x] `feature-0015 Document the feature flags`: the README
