# 0031 A dashboard for counterfactuals

## Approach

The four panels move as text from `harness-usage.json` to a new file beside it, `harness-counterfactuals.json`.
Grafana's
file provider loads every file of that directory, so nothing under `grafana/provisioning/` changes.

**The move is a cut and a paste.** Both files are hand-formatted, so the objects of panels 40 to 43 are cut from the one
and pasted into the other, and neither file is parsed and written again. In a pasted panel only the `gridPos` line
changes. In `harness-usage.json` the only other change is the comma after panel 30, which becomes the last one.

**The new file** opens as `harness-usage.json` does, with the same `tags`, `timezone`, `schemaVersion`, `editable`,
`time` and `templating`, and differs in three values: `uid` is `harness-counterfactuals`, `title` is
`Harness Counterfactuals`, and `refresh` is `""`, as in `harness-units.json`. The panels keep their heights:

| Panel | `gridPos` |
|---|---|
| 40 | `{ "h": 10, "w": 24, "x": 0, "y": 0 }` |
| 41 | `{ "h": 9, "w": 12, "x": 0, "y": 10 }` |
| 42 | `{ "h": 9, "w": 12, "x": 12, "y": 10 }` |
| 43 | `{ "h": 8, "w": 24, "x": 0, "y": 19 }` |

**What proves that nothing else changed.** The tests cannot read the old file, so they hold two SHA-256 digests of it,
taken as the test of unit 0029 takes its own, over `JSON.stringify` of the parsed file. Both were computed on `63da414`,
the head this plan is written against:

- `harness-usage` without panels 40 to 43:
  `20b8177bec9e334a05223bf46362aa0f9b1df8c5124cceaf7d06659a95fc56be`
- The array of panels 40, 41, 42 and 43, each without its `gridPos`:
  `8d86b375e310097f1063bfbc3a9aaa2e675be4c858d0a421cc5896a587a45db6`

Together they cover all that `REST_OF_USAGE` of unit 0029 covers, and the three queries it leaves out, so they replace
it. The selectors are compared with those of `harness-usage`, which the first digest pins.

**The tests load the new file when they run**, by a function as `units()` does, and not at the top of the module. At the
commit of the failing tests the file does not exist, and a load at the top would fail every test of the module.

**What stays as it is.** The comments of `01-schema.sql` and of migration 008 say why the sums were made, at the time
they were made. The scripts of unit 0029 are frozen.

Nothing is put to use on the server. That the panels draw in a running Grafana is the human's to see after the review,
once the dashboards are copied as the README's "Updating the server stack" says.

## Files

- `server/grafana/dashboards/harness-counterfactuals.json`: new, the four panels
- `server/grafana/dashboards/harness-usage.json`: panels 40 to 43 go
- `agent/test/dashboards.test.js`: the tests of the two files, and the source of the queries of panels 40 to 42
- `agent/test/check-copy-sums.test.js`: the tests that run the `panels` mode go
- `README.md`: the provisioned dashboards, and which panels read the sums
- `changes/0029-faster-counterfactual-panels/record.md`: an amendment, and nothing else of that unit

## Tasks

### The failing tests

- [x] In `dashboards.test.js`, take 40, 41, 42 and 43 out of the panel numbers that the test "harness-usage no longer
  holds the run and read panels, and keeps its other panels" expects (R1, R6, R8)
- [x] There, add `counterfactuals()`, which loads `harness-counterfactuals.json`, and test that its `uid` and `title`
  are those of the approach, its `time` is `now-30d` to `now`, its `timezone` is `browser` and its `refresh` is `""`
  (R1, R5, R8)
- [x] Test that its panels are 40, 41, 42 and 43 in that order, each with the `gridPos` of the approach (R1, R3, R8)
- [x] Test that the panels without `gridPos` have the second digest of the approach (R2, R8)
- [x] Test that its `templating` equals that of `harness-usage`, and that every query of its panels holds
  `IN ($device)`, `IN ($harness)` and `IN ($model)` (R4, R8)
- [x] Replace `REST_OF_USAGE` and its test, "harness-usage is unchanged but for the queries of the scenarios of panels
  40, 41 and 42", by a test that all of `harness-usage.json` as loaded has the first digest of the approach, with a
  comment that says it was taken before the four panels moved (R6, R8)
- [x] Make `scenarioQuery` read the panel from `counterfactuals()`, so that the four tests of unit 0029 that run the
  queries of panels 40 to 42 against a database take them from the new dashboard. Their expectations do not change (R2,
  R8)
- [x] In `check-copy-sums.test.js`, remove the test "selection 3 is one whose panels hold rows, and the script fails
  where there is none" with its helper `mostlyUnpriced`, and from "both modes run against a database, and leave it as it
  was" the part that runs `panels`, renaming it to the `scenario` mode. Remove `scratch` and the imports that nothing
  uses any more, and say in the header that the `panels` mode is not run here, since it reads the dashboard of a
  checkout from before unit 0031. Every other test of the file stays, that of the arguments of both modes included (R8)

### The dashboards

- [x] Write `harness-counterfactuals.json` with the head and selectors of the approach and the four panels, pasted as
  text, with only their `gridPos` changed (R1, R2, R3, R4, R5)
- [x] Cut the four panels from `harness-usage.json`, with the blank line before them and the comma after panel 30 (R1,
  R6)

### The documentation

- [x] In the README's "Server stack", say that four dashboards are provisioned, with `harness-counterfactuals` among
  them, and describe it (**Harness Counterfactuals**) beside `harness-runs` and `harness-units`: the actual cost over
  time against that of each stored scenario, what the local model saves, the cheapest alternative per project and the
  rates applied per model, with the selectors of `harness-usage`, on the last 30 days, without a refresh of its own (R7)
- [x] In "Migration 008: the sums of the scenarios", name `harness-counterfactuals` in place of `harness-usage` as the
  dashboard whose three panels read the table. In "Data model" and in "Changing the dashboard models", where the text
  says that panels of "the dashboard" read the sums, name `harness-counterfactuals` too (R7)
- [x] Under `## Amendments` in the `record.md` of unit 0029, add an entry that says that the `panels` mode of
  `check-copy.mjs` reads the dashboard of a checkout from before unit 0031, which moved panels 40 to 42 to
  `harness-counterfactuals`, and that the tests that ran that mode against the tree went with the move (R8)

### The review of `a67f715`

- [x] For `C1`, move the checks of the three selectors in one query to a function of its own in `dashboards.test.js`,
  given the query and the panel's number, so that the test of the selectors nests no deeper than two levels (R4, R8)

## Verification

- [x] At the commit of the failing tests, the tests that fail are those of the new file, the two of what `harness-usage`
  holds and the four that run the queries of panels 40 to 42, and no other (R8)
- [x] The lines of panels 40 to 43 before the move, from `git show`, and those of the new file differ by `diff` only in
  the four `gridPos` lines, and `git diff` of `harness-usage.json` shows only removed lines and the comma of panel 30
  (R2, R6)
- [x] `npm test` in `agent/` passes with no test skipped (R8)
- [x] `grep -n "harness-usage\|dashboard" README.md` shows no place left that puts one of the four panels on
  `harness-usage` (R7)
- [x] `npm run check-changes` passes, and `git diff` of the directory of unit 0029 shows only the amendment (R8)

## Commit Points

- [x] `feature-0031 Write the plan`: this plan and its log entry
- [x] `feature-0031 Test the dashboard for counterfactuals`: the changes of both test files, with the start of the work
  in the record
- [x] `feature-0031 Move the counterfactual panels to a dashboard of their own`: the two dashboards, after which the
  whole suite passes
- [x] `feature-0031 Document the dashboard for counterfactuals`: `README.md` and the amendment of unit 0029
- [x] `feature-0031 Check the selectors of one query in a function of its own`: the fix of `C1`
