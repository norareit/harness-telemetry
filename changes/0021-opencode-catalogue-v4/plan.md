# 0021 Read the price catalogue of OpenCode 2 under its new key

## Approach

Only `readCatalog` in `agent/src/pricing.js` knows the key. `CATALOG_KEY` becomes `CATALOG_KEYS`, the two keys in the
order they are tried: `models-dev:v4:catalog`, then `models-dev:v3:catalog`. The order decides and not the `updatedAt`
of the rows, so a usable v4 row is read also when the v3 row is fresher (R2).

`readCatalog` is split, so that a failure in one row does not end the reading of the other:

* `readCatalogRow(db, dbPath, key)` reads one row with the checks there are now, in their order, and returns what
  `readCatalog` returns now: null when there is no such row, `{ ignored: reason }` when the row is unusable, and
  `{ table, updatedAt, path }` otherwise. It catches its own errors, so that a value or a body that does not parse makes
  that row unusable and no more. `path` and the start of every reason are `<db>#kv:<key>`, so that a reason names the
  row it is about (R3). Today a reason names the database alone, which no longer says which of two rows was ignored
* `readCatalog(dbPath)` opens the database, looks up the `kv` table, and tries the keys in order until a row is usable.
  It returns `{ catalog, ignored }`: `catalog` is the usable row or null, and `ignored` the reasons of the unusable rows
  tried before it. A missing file, a missing `kv` table and a database with neither row give
  `{ catalog: null, ignored: [] }`. A file that is not a database gives one reason, which names the database alone, as
  now

`loadPricing` adds those reasons to `meta.ignored` after that of `models.json`, and compares `catalog` with
`models.json` as it does now. The freshness rule, `usableTable`, `fromCatalog` and `fromCatalogCost` do not change.
Neither does `agent/src/doctor.js`: its checks print `meta.modelsPath` and `meta.ignored`, which carry the key.

A `models-dev` key of any other version stays unread and unreported: item 1 of the spec's "Beyond the request" was not
taken.

## Files

- `agent/test/pricing.test.js`: the catalogue tests run under both keys, and new tests for two rows
- `agent/test/cli.test.js`: `doctor --only "price table"` over a database with the v4 row alone
- `agent/src/pricing.js`: `CATALOG_KEYS`, `readCatalogRow`, `readCatalog`, its use in `loadPricing`, and the comments
  that name the key
- `README.md`: the paragraph under "Pricing" that names the row

## Tasks

- [x] In `agent/test/pricing.test.js`, give the helpers `v2Catalog` and `catalogRow` the key of the row they write, and
  run these existing tests once per key, with the key in the test's name: the catalogue wins when it is fresher
  (asserting `meta.modelsPath` is `<db>#kv:<key>`), `models.json` wins when it is fresher, and every `UNUSABLE` case. In
  the `UNUSABLE` cases assert also that `meta.ignored` holds exactly one reason and that it starts with
  `<db>#kv:<key>: `. The tests with the v4 row alone that expect the catalogue or a reason fail without the fix (R1, R2,
  R3, R4)
- [x] In the same file, add tests for a database with both rows, each row with another input price so that the test sees
  which one was read (R2, R3, R4):
    - A usable v4 row of 3 days and a v3 row of 1 day beside a `models.json` of 5 days: the v4 row is read,
      `meta.modelsPath` names its key and `meta.ignored` is empty
    - The same rows beside a `models.json` of 2 days: `models.json` wins, since the v3 row is not read
    - An unusable v4 row beside a usable v3 one, once with an empty body and once with a value that is not JSON: the v3
      row is read, `meta.modelsPath` names its key, and `meta.ignored` holds one reason, which starts with
      `<db>#kv:models-dev:v4:catalog: `
    - Both rows unusable: `models.json` is used, and `meta.ignored` holds a reason for each key, v4 first
- [x] In `agent/test/cli.test.js`, add a test that points `pricing.catalogDb` at a database made by `openCodeDb` with
  the v4 row alone, updated now, and `pricing.modelsJson` at a `models.json` dated 5 days ago, and asserts that
  `doctor --only "price table"` exits with 0 and names `<db>#kv:models-dev:v4:catalog` (R1, R3, R4)
- [x] In `agent/src/pricing.js`, replace `CATALOG_KEY` by `CATALOG_KEYS`, with a comment on why the order matters and
  why the keys are listed rather than matched by pattern, split `readCatalog` as described above, and adapt
  `loadPricing` (R1, R2, R3)
- [x] In the same file, update the comments that name the v3 key or "v3 schema": the header, the one above
  `loadPricing`, the one above `readCatalog`, and the one above `fromCatalogCost`, which says that the shape of `cost`
  is the same under both keys (R1, R2)
- [x] In `README.md`, under "Pricing", name both keys where the paragraph names the `kv` row: `models-dev:v4:catalog`,
  or `models-dev:v3:catalog` where the v4 row is missing or not usable. The rest of the paragraph keeps its meaning (R5)

### Review fixes

- [x] `P1`: this task accounts for work already done in `45d496b`. In `agent/test/pricing.test.js`, the eight existing
  tests that need some catalogue, and not one under a given key, give the helpers the v4 key, since the helpers now take
  one: the five of an unusable `models.json` beside a catalogue, the one of a missing `models.json`, the one of an
  unusable catalogue without `models.json`, and the one without `catalogDbPath`. The first six fail without the fix only
  because of that key, and say nothing more about it than the tests above (R1)
- [x] `C1`: in the same file, give the bindings `t`, `s` and `p` full names in the tests that run once per key (R4)

## Verification

- [x] At the commit of the tests, `npm test` in `agent/` fails only in tests that this unit adds or changes, and the
  cases with the v3 row alone fail only where they assert that a reason names the key
- [x] At the last commit, `npm test` in `agent/` passes. The suite had 611 passing tests before the unit
- [x] `grep -rn "models-dev:v3" agent/src README.md` shows no place that names the v3 key as the only one
- [x] `npm run check-changes` passes

## Commit Points

- [x] The tests of `agent/test/pricing.test.js` and `agent/test/cli.test.js`, before the code
- [x] `agent/src/pricing.js` with its comments, and `README.md`
