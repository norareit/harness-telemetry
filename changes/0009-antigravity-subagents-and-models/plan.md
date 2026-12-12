# Read Antigravity subagents and models other than Gemini

## Approach

The change is in `agent/src/sources/antigravity.js`, where a generation's blob becomes an event. The pipeline after it
needs no change: `ingestEvent` prices an event again only when its provider, model or tokens differ from the stored
ones, and `LocalStore.record` updates a stored event under its key and queues it for the ship.

Reading the entries of field 20 (R1, R2):

* `lastStepIndexOf` decodes the entries and takes the last one of its key. That decoding moves to a function
  `metadataOf(call)`, which returns a `Map` of every entry that decodes, the last of a key winning, as protobuf reads a
  map. `lastStepIndexOf` then takes that map. An entry that does not decode is left out, as today
* A new function `subagentFieldsOf(metadata)` returns `{ agent, role, is_sidechain }`. Without a `parent_cascade_id`
  that is a non-empty text it returns null, null and false, whatever `subagent_type` says. With one, `is_sidechain` is
  true and `agent` and `role` are the `subagent_type`, or null when that is missing, empty or fails the shape check
* The shape check is the one `wellFormed` in `agent/src/homes.js` holds `agent` and `role` against: text of at most 500
  UTF-8 bytes, well formed and without a NUL. It is exported from there as `wellFormedLabel(value)` and used by
  `wellFormed`, by `wellFormedRead` for `role`, and by the source, so that the bound is written once. The source
  applies it to the device's own conversations and to a home's alike, before `homeEvents`, which would otherwise drop
  the event
* `generationEvent` sets the three fields. The `role: null` that `readConversation` adds goes away, while `session_id`
  and `run` stay the conversation id (R1, R4)

The model (R3):

* A function `withoutEffort(name)` removes one `-none`, `-low`, `-medium`, `-high`, `-xhigh` or `-max` from the end of
  a name, for a model of any vendor. `parseGeneration` applies it to the decoded name, before `providerFromModel` and
  the event. It is local to the source, as the spec decides, and the pricing is not touched

`doctor` reads conversations through the same `readConversation` and needs no change.

The test of the backfill (R5) goes through the CLI on a `scratch()`. It writes the stored events, as the agent recorded
them before this change, with `LocalStore.record` into the scratch's data directory rather than by a first sync, so that
they do not depend on the code under test. The price of `anthropic/claude-sonnet-5-5` comes from `writeOverrides`, since
the fixture table does not list it.

This sandbox's Antigravity home holds no conversation, so the run on a copy of the real home cannot be made here. It is
set out under Verification for the maintainer.

## Files

- `agent/src/homes.js`: `wellFormedLabel`, exported and used by `wellFormed` and `wellFormedRead`
- `agent/src/sources/antigravity.js`: `metadataOf`, `subagentFieldsOf`, `withoutEffort`, and the comments that describe
  the row and the event
- `agent/test/helpers.js`: `agyMetadata(key, value)`, an encoded entry of field 20
- `agent/test/antigravity.test.js`: the subagent, model and backfill tests
- `agent/test/runs.test.js`: the run and role of an Antigravity subagent
- `README.md`: the sections "The Antigravity source" and "A run and its role"

## Tasks

- [x] In `agent/src/homes.js`, extract `wellFormedLabel(value)` and use it for `PLAIN_LABELS` in `wellFormed` and for
  `role` in `wellFormedRead`. In `agent/src/sources/antigravity.js`, extract `metadataOf(call)` and have
  `lastStepIndexOf` take its result. Run `npm test` in `agent/`: everything passes with no test changed. Commit
  (commit point 1) (R1, R4)
- [x] In `agent/test/helpers.js`, export `agyMetadata(key, value)`, which encodes one entry of field 20, `value` a
  string or a buffer, and use it for the `last_step_index` entry of `agyGeneration`. The tests pass further entries
  through its `extra` (R5)
- [x] Add to `agent/test/antigravity.test.js` the tests of a subagent (R1, R2, R5):
    - a generation with `parent_cascade_id` and `subagent_type` `research`, in a conversation of its own beside its
      parent's, gives `agent` and `role` `research` and `is_sidechain` true, with `session_id` and `run` its own
      conversation's id and the `message_id` and tokens of any other. The parent's gives null, null and false
    - a `parent_cascade_id` that is missing, empty or not UTF-8 gives null, null and false, also beside a
      `subagent_type`
    - with a `parent_cascade_id`, a `subagent_type` that is missing, empty, not UTF-8, of 501 bytes or with a NUL gives
      an event with `agent` and `role` null and `is_sidechain` true, and one of 500 bytes is kept. It holds for the
      device's own root and for an extra home
- [x] Add to `agent/test/antigravity.test.js` the tests of the model (R3, R4, R5):
    - `claude-sonnet-5-5-<effort>` gives `claude-sonnet-5-5` and `anthropic` for each of the six efforts, and
      `gemini-4-hydrogen-high` gives `gemini-4-hydrogen` and `google`
    - `claude-opus-5-5`, `gemini-4-hydrogen` and names that hold an effort elsewhere than as their last part, as
      `claude-low-5` and `mystery-maximum`, stay as they are
    - a Claude generation with cache reads has the token fields a Gemini one with the same counters has
- [x] Add to `agent/test/antigravity.test.js` a test through the CLI of a `backfill` over a store with the events as
  recorded before the change (R1, R3, R4, R5):
    - the databases hold a main conversation and a subagent's, both on `gemini-4-hydrogen`, and a conversation on
      `claude-sonnet-5-5-low`
    - the store holds the event of each under its key, with the `ts`, tokens and `run` a read gives, `agent` and `role`
      null and `is_sidechain` false. The subagent's has a valuation that no table here would give, and the Claude one
      the model `claude-sonnet-5-5-low`, `priced_by` `none` and a cost of 0
    - `backfill --no-ship` reports `new=0 changed=2 unchanged=1`, and the store holds the same three keys
    - the subagent's event has its `agent`, `role` and `is_sidechain` and keeps its cost, rates and `priced_at`. The
      Claude one has the model `claude-sonnet-5-5`, `priced_by` `override` and the cost its tokens give at the
      override's rates
- [x] In `agent/test/runs.test.js`, retitle the Antigravity test to say that a main conversation has no role, and add
  one for a subagent: its run is its own conversation and its role the `subagent_type` (R1, R2, R5)
- [x] Run `npm test` in `agent/`: only tests added above fail, and those that pin what stays (a generation without a
  parent, a name without an effort, the tokens) pass. Log in `record.md` which failed, and commit the tests (commit
  point 2) (R5)
- [x] In `agent/src/sources/antigravity.js`, add `subagentFieldsOf` and have `generationEvent` set `agent`, `role` and
  `is_sidechain` from it, removing `role: null` from `readConversation` (R1, R2)
- [x] In `agent/src/sources/antigravity.js`, add `withoutEffort` and apply it to the decoded name in `parseGeneration`
  (R3)
- [x] In the header comment of `agent/src/sources/antigravity.js`, name `parent_cascade_id` and `subagent_type` beside
  `last_step_index`, seen with `agy` 1.5.28 and 1.5.30, and the effort at the end of a Claude model's name. Correct the
  comment of `parseGeneration` where it lists what the conversation supplies (R1, R3)
- [x] Run `npm test` in `agent/`: everything passes. Commit the source (commit point 3) (R1, R2, R3, R4)
- [x] Update `README.md` (R6):
    - "The Antigravity source", "Provider and model": the model is the name in the row without the effort at its end,
      with the six efforts and an example, and the event is priced under that name
    - "The Antigravity source", "Other fields": `git_branch` is empty. A generation with a `parent_cascade_id` is a
      subagent's: `is_sidechain` is true and `agent` its `subagent_type`, empty where that is missing or not usable. Its
      `session_id` stays its own conversation, so it is a session of its own. For any other, `agent` is empty and
      `is_sidechain` false
    - "The Antigravity source", after the fields: events stored before this version are put right by one
      `harness-usage backfill`, after `harness-usage backfill --dry-run` has shown no event as new. A subagent's keeps
      its valuation, and one whose name loses its effort is priced at the rates of that day
    - "The Antigravity source", "Known limits": replace the item on subagents and models other than Gemini by the five
      known limits of the spec, worded for a reader of the README. The other items stay
    - "A run and its role", the Antigravity item: `run` is the conversation, a subagent's own, `role` is a subagent's
      `subagent_type`, and a main conversation has none
- [x] Run `npx agentrite wrap` on `README.md` and the unit's Markdown files, and commit (commit point 4) (R6)
- [x] In `README.md`, say in "The Antigravity source" that only a `parent_cascade_id` that is a text and not empty makes
  a generation a subagent's, and in "A run and its role" that a subagent has no `role` where its `subagent_type` is
  missing or not usable (review finding `S1`, R6)
- [x] In this plan, have the run on a copy of the real home read each event's fields from the copy's store, which `show`
  and `doctor` do not print (review finding `P1`, R5)
- [x] In `agent/test/runs.test.js`, wrap the import of the helpers to 120 characters (review finding `C1`)
- [ ] In this plan, give the event in the snippet that reads the copy's store no one-character name (review finding
  `C2`)

## Verification

- [x] `npm test` in `agent/` passes, also run as `HOME=$(mktemp -d) npm test` (R5)
- [x] `npm run check-changes` passes

The run on a copy of the real Antigravity home (R5) is made on the desktop client before rollout, by the maintainer or a
session there, and logged in `record.md`. It has no box, since no run in the sandbox can tick it:

1. With no `agy` running, copy `conversations/` and `conversation_summaries.db`, each database with its `-wal` file, to
   a
   temporary directory, without the login
2. Write a throwaway configuration whose `sources.antigravity.root` is the copy, with the other sources disabled, no
   `homes` and `postgres.dsn` null, and name it in `HARNESS_USAGE_CONFIG`, with an empty directory in
   `HARNESS_USAGE_DATA_DIR`
3. From a checkout of the unit's branch, run `node agent/src/cli.js sync --no-ship` and then
   `node agent/src/cli.js doctor`, both with the two variables of step 2. `doctor`'s `antigravity conversations` check
   gives the number of events and passes. Checks that fail for what the throwaway configuration leaves out, as the
   unset DSN, say nothing about the reader
4. Neither command prints an event's fields, so read them from the copy's store:

   ```sh
   node -e '
     const { DatabaseSync } = require("node:sqlite");
     const db = new DatabaseSync(process.env.HARNESS_USAGE_DATA_DIR + "/state.sqlite", { readOnly: true });
     for (const { payload } of db.prepare("SELECT payload FROM outbox ORDER BY ts").all()) {
       const { session_id, model, agent, role, is_sidechain, priced_by, cost_usd } = JSON.parse(payload);
       console.log(session_id, model, agent, role, is_sidechain, priced_by, cost_usd);
     }
   '
   ```

5. Expect as many lines as `antigravity conversations` counts events, the two subagents' with `is_sidechain` true and
   their type as `agent` and `role`, and the Claude ones under a model without an effort and priced, where the price
   table lists the model

The `backfill --dry-run` and the `backfill` on the live store are the maintainer's rollout, after the review.

## Commit Points

- [x] `feature-0009 Share the label check and the decoding of a generation's metadata`: the refactoring, which changes
  no behavior
- [x] `feature-0009 Add the tests of Antigravity subagents and model efforts`: the helper and the tests, failing only
  where they cover the new behavior
- [x] `feature-0009 Read Antigravity subagents and remove the effort from a model's name`: the source
- [x] `feature-0009 Describe Antigravity subagents and models`: the README
