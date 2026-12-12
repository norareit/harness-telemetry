# 0021 Read the price catalogue of OpenCode 2 under its new key

## Context

On a device with OpenCode 2 the agent prices from the models.dev catalogue that OpenCode keeps in its database, in a
row of the table `kv`. The key of that row holds a version. OpenCode 2.4.2, which the reading was written against
(`changes/history-025-*`), used `models-dev:v3:catalog`.

### Observed behavior

On the desktop client on 2026-12-12, with OpenCode 2.4.5, `doctor`'s "price table" names `models.json`, last written
on 2026-12-07 and 5.7 days old. The database holds a catalogue refreshed the same day, under `models-dev:v4:catalog`,
and no row under the v3 key. `gpt-6.3-astra`, released on 2026-12-11, is in that catalogue and not in `models.json`,
so its 124 events were stored without a price, and `doctor` fails "models priced" and "no unpriced billable events".

### Expected behavior

The agent prices from the catalogue OpenCode 2.4.5 keeps, since it is fresher than `models.json`.

### Steps to reproduce

1. On a device with OpenCode 2.4.5 that has fetched its catalogue, and a `models.json` older than that
2. Run `harness-usage doctor --only "price table"`
3. It names `models.json`

### Root cause

The agent looks up the v3 key alone. A database without that row counts as one without a catalogue, the normal case
under OpenCode 1, so the agent falls back to `models.json` and says nothing.

### Fix

The agent looks up the v4 key too. The shape of the row and of its prices is unchanged: the agent's conversion gave
the same input, output and cache rates as models.dev's own table of that day for all 9,903 models in both. On a
scratch copy of the agent with only the key changed, "price table" named the catalogue with 10,963 models, and "models
priced" passed.

## Requirements

1. The agent reads the catalogue under `models-dev:v4:catalog`, with the rules it has now for when a catalogue is
   usable and when it wins over `models.json`.
2. A database that holds the catalogue only under `models-dev:v3:catalog` is priced from it as now. Where both rows
   are there, the v4 one is read, and the v3 one only when the v4 one is not usable.
3. Where `doctor` and the other commands name the catalogue, they name the key that was read.
4. Unit tests cover a database with the v4 row alone, which fails without the fix, with the v3 row alone, with both,
   and with an unusable v4 row beside a usable v3 one.
5. The README names both keys where it says which row the prices come from.

## Decisions

* **Usage supported.** The agent on a device whose OpenCode is version 1, or a version 2 that keeps its catalogue
  under either key.
* **The v3 key stays.** Devices move to a new OpenCode one by one. Without it, a device still on 2.4.2 would fall back
  to its old `models.json` as silently as this one did.
* **The two keys, not any version.** A later version may change the shape of the prices, and a price read wrongly is
  frozen in the events. A missing price shows in `doctor` and can be repaired.

## Non-goals

* Repricing the events stored without a price. Once the fix is put to use, the human runs
  `harness-usage reprice --unpriced-only`
* The events of `claude-sonnet-5-5-low`, which unit 0009 covers

## Beyond the request

1. `doctor`'s "price table" fails when the database holds a catalogue under a `models-dev` key of a version the agent
   does not know. It costs one more query and a test. Without it, the next change of the key again shows only once a
   new model has no price, or once `models.json` is 14 days old, which `doctor` reports either way and `reprice`
   repairs.
