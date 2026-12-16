# 0026 Read the sessions of AgentRite's variants

## Approach

Every place that files a home's usage or labels takes the project from one function, `homesInConfigOrder` in
`agent/src/homes.js`: `inputsFor` gives it to the events of every harness (`homeEvents`, and the OpenCode home
database in `sources/opencode.js`), and `expandHomes` gives it to the traces (`tracesOf` in `traces.js`). Resolving
`project` `*` there is enough for R1: no source, the trace reading, the store or the sink changes.

* `expandPattern(pattern, fs)` returns, for each directory it yields, the name the first `*` segment of the pattern
  matched along the way to it, as `{ path, matched }`, with `matched` undefined for a pattern without `*`. The
  directories are those it yields today, in the same order
* `homesInConfigOrder` sorts by `path` as it sorts the paths today, and sets `project`:
    * to `matched` when `entry.project` is exactly the string `*` and `matched` is defined
    * otherwise as today: `expandHome(entry.project)` when `entry.project` is set, `basename(home)` when it is not
* An entry whose `project` is `*` and whose `home` holds no `*` keeps today's result, the literal `*`, with no branch
  and no test of its own, as the spec's decision puts it outside the supported usage
* The precedence of a directory reached twice is unchanged, so with the README's two entries a variant's directory is
  reached only by the second, and a project's directory only by the first

The doc comments of `expandHomes` and `homesInConfigOrder` say what `project` `*` gives, and the comment on `homes` in
`config.js` names it beside `project?`.

Nothing here reads AgentRite's layout: `project` `*` is a rule of the entries, so no feature flag guards it, as the
spec decides. `doctor`'s "unlisted homes" check takes its listed homes from `expandHomes` and needs no change.

## Files

- `agent/src/homes.js`: `expandPattern` reports the name the first `*` matched, and `homesInConfigOrder` resolves
  `project` `*` to it; the doc comments
- `agent/src/config.js`: the comment on `homes`
- `agent/test/homes.test.js`: unit tests of `expandHomes` with `project` `*` and with a project that is not `*`
- `agent/test/variant-homes.test.js`: new, an in-process sync of two projects with a variant each
- `README.md`: "Extra homes"

## Tasks

- [x] In `agent/test/homes.test.js`, under the `expandHomes` tests, add a test: in a temporary directory `dir`, make
  `dir/alpha/variants/feature-0001-a--opus` and `dir/beta/variants/feature-0002-b--sol`, and assert that
  `expandHomes([{ home: join(dir, "*", "variants", "*"), project: "*" }])` gives the two homes, sorted by path, with
  the projects `alpha` and `beta` (R1, R3)
- [x] In the same file, add a test: with the README's two entries, `{ home: join(dir, "*") }` and
  `{ home: join(dir, "*", "variants", "*"), project: "*" }`, over the tree of the task above, `expandHomes` gives
  `dir/alpha` and `dir/beta` under `alpha` and `beta`, and each variant's directory under its project's name (R1, R3)
- [x] In the same file, add a test: `{ home: join(dir, "*", "variants", "*"), project: "fixed" }` over the same tree
  gives both variants' directories under `fixed`, as a project that is not `*` is used as before (R3)
- [x] Add `agent/test/variant-homes.test.js`, with a header comment naming unit 0026, that uses `inProcessArea()` from
  `test/helpers.js`. It writes the configuration with `features: { reads: true, units: true }` and `homes` the two
  entries of the README's example, rooted at `join(area.root, "agentrite")` in place of
  `~/.local/share/agentrite`. It makes the projects `alpha` and `beta`, each with one variant directory under
  `variants/`, named after a branch with `--` (as `feature-0001-a--opus` and `feature-0002-b--sol`). In each variant's
  directory it writes a Claude Code session with `ccSession` and `ccTurn` and a trace with `writeTrace` and
  `traceLine`, the session ids and request ids differing between the two variants, and each trace line naming the
  session of its own variant and its variant (`opus`, `sol`). After `runSync({ noShip: true })` it asserts that
  `area.events()` holds each variant's event under its project's directory name, `alpha` or `beta`, and that
  `area.labels()` holds each variant's label under the same project, with the variant its trace line names. Nothing
  it writes lies outside `area.root` (R1, R3)
- [x] Run `npm test` in `agent/`, and see the new tests of `project` `*` fail, with `*` as the project, and every other
  test pass, the test of a project that is not `*` included (R1, R3)
- [x] In `agent/src/homes.js`, have `expandPattern` return `{ path, matched }` for each directory, `matched` being the
  name the first `*` segment matched on the way to it and undefined for a pattern without `*`, and adapt its one
  caller, `homesInConfigOrder`, to sort by `path` and to deduplicate by the real path of `path` as today (R1)
- [x] In `homesInConfigOrder`, set `project` to `matched` when `entry.project` is exactly `*` and `matched` is defined,
  and as today otherwise; update the doc comments of `expandHomes` and `homesInConfigOrder` and the comment on `homes`
  in `agent/src/config.js` to say what `project` `*` gives (R1)
- [x] Run `npm test` in `agent/`, and see every test pass (R1, R3)
- [x] In "Extra homes" of `README.md`, add `{ "home": "~/.local/share/agentrite/*/variants/*", "project": "*" }` to the
  example, directly after `{ "home": "~/.local/share/agentrite/*" }` (R2)
- [x] In the bullet on `project`, say that `project` `*` stands for the name of the directory that the first `*` of the
  entry's `home` matched, so that the second entry files each variant under its project's directory name, the name
  the first entry files that project's other usage under (R2)
- [x] In the paragraph after the bullets that says the first example is where an AgentRite sandbox writes each
  project's harness logs, say that the second entry is where the sandbox writes the sessions and the session trace of
  each variant of a unit, from the release of AgentRite that holds its unit 0181, each in a directory under
  `variants/` of its project's directory named after the variant's branch (R2)
- [x] In the same place, say that on each device the installation is updated to a version that holds this change
  before the second entry is added to `config.json`, since an older version files the usage of every variant under the
  project `*`, and a later sync, a `backfill` included, does not move it (R2)
- [x] Run `npx agentrite wrap README.md` and check that every changed line of `README.md` and of the code is at most
  120 characters (R2)

## Verification

- [x] `npm test` in `agent/` passes
- [x] `HOME=$(mktemp -d) npm test` in `agent/` passes, the suite run with an empty `HOME`
- [x] `git diff` of the unit touches no file outside `agent/src/homes.js`, `agent/src/config.js`,
  `agent/test/homes.test.js`, `agent/test/variant-homes.test.js`, `README.md` and the unit's directory
- [x] `npm run check-changes` at the root passes after the last commit
- [x] The live installation at `~/.local/lib/harness-telemetry`, its timers and its `config.json` are not touched

## Commit Points

- [x] `feature-0026 Test project * of a homes entry`: the tests of `agent/test/homes.test.js` and
  `agent/test/variant-homes.test.js`, where the tests of `project` `*` fail
- [x] `feature-0026 Resolve project * of a homes entry`: `agent/src/homes.js` and `agent/src/config.js`, with every
  test passing
- [x] `feature-0026 Document the entry for AgentRite's variants`: `README.md`
