# OpenCode 2 usage recorded outside its messages is counted

## Context

The OpenCode source of plan 025 (`changes/history-025-*`) records one usage event per assistant message: a `message`
row of the 1.x tables, or a `session_message` row of type `assistant` of the 2.x tables whose id is not also in
`message`. `doctor`'s "opencode reconciliation" check holds the sum of those messages, which it reads and parses with
code of its own and not with the extractor's, against the rollup columns of each session, `tokens_input`,
`tokens_output`, `tokens_reasoning`, `tokens_cache_read` and `tokens_cache_write`: of
`session` for 1.x, and of `session_v2` for every 2.x session. Plan 025 was written against OpenCode 2.4.2. The client
now runs OpenCode 2.4.5.

### Observed behavior

On the client on 2026-12-11, against its live OpenCode database, read only, `harness-usage doctor` fails the
"opencode reconciliation" check with `2.x: 403/434 sessions reconcile`, the first mismatch being a session whose
assistant messages sum to 7,377 input and 15 output tokens against a rollup of 7,854 and 64.

The 401 sessions that OpenCode 2 converted from 1.x all reconcile. The 31 mismatches are all among the 33 sessions
that exist only in the 2.x tables, every one of them created by OpenCode 2.4.5. In every mismatch the rollup exceeds
the message sum in one or more counters and falls short of it in none, so these tokens are in the rollup and in no
event the agent records:

* 30 sessions have a title OpenCode generated and nothing else unusual. Their rollup exceeds the message sum by
  roughly the size of one title request: about 448 input and 10 output tokens for `openai/gpt-6.2-sol`, and about 477
  input and 35 to 70 output tokens for the local `llamacpp` models, where the input shows in some sessions as about 473
  cache-read tokens and 4 input tokens instead
* One session has a generated title and also one compaction. Its rollup exceeds the message sum by 1,885 input, 8,767
  output and 124,811 cache-read tokens. Its `compaction` row of `session_message` holds the summary and no tokens
* The two sessions that reconcile are the two with no title, whose first request did not get as far as one

OpenCode's `cost` is 0 for every message and every rollup of these sessions, so a gap in cost could not be observed.

### Expected behavior

Every token OpenCode 2 adds to a session's rollup is recorded as usage, and the "opencode reconciliation" check passes
on this database: 434 of 434 sessions reconcile for 2.x, and the 1.x part as before.

### Steps to reproduce

1. On a machine with OpenCode 2.4.5, start a new session and send one prompt, so that OpenCode generates the session's
   title
2. Run `harness-usage doctor --only "opencode reconciliation"`
3. The check fails for the new session: its `session_v2` rollup exceeds the sum of its `assistant` rows by the title
   request's tokens

### Root cause

Established from the database and from the code of the installed OpenCode 2.4.5, whose bundle holds its JavaScript as
text; the sessions above are the reproduction.

OpenCode 2.4.5 makes three kinds of model request that are not an assistant message of the session: the title of a
session, a compaction's summary, and a session generation request. For each it publishes the event
`session.usage.recorded`, whose schema is the session id, a `source` of `title`, `compaction` or `generate`, the cost
and the tokens, and which names no model. Its projection into the database adds the cost and the tokens to the
`session_v2` row, `tokens_input = tokens_input + tokens.input` and so on for each counter, and leaves the row's
`time_updated` as it was. The projection of the session's messages ignores the event, so no `session_message` row and
no `session_part` row carries those tokens. A compaction is stored as a `session_message` row of type `compaction`
with its summary and without tokens.

Nothing else in the database keeps them: the `event` table is empty on this machine, and the `job` table has no row
for the example session. So the rollup is the only place the usage of these requests exists, and it exists there as a
sum per session, with no split by source, no model and no time.

The 1.x tables are not affected: 1.x stored a compaction as an assistant message with its tokens, and its rollup is
the sum of the assistant messages. A converted session reconciles because the conversion computed its rollup from its
messages, and it shows the gap only once OpenCode 2.4.5 adds a compaction or a generation request to it.

The rollup is only ever increased in 2.4.5: the only statements that set it are this increment, the conversion's sum
of a session's messages, the 1.x synchronisation, and a zero on creation. Whether a forked session's rollup starts at
zero while it holds copies of its parent's messages was not checked.

### Fix

The source records, for each 2.x session, the part of its rollup that its messages do not account for: the rollup
less the sum of the messages it records for that session. That remainder is one usage event of the session, kept
current on every sync, down to zero. `doctor`'s check sums the same events, with the extractor's rules for which
message rows count where today it has rules of its own, and fails only where the messages hold more than the rollup.

## Requirements

1. For each `session_v2` session whose rollup exceeds, in at least one counter, the sum of the messages the source
   records for it, and falls short of it in none, the source records one further usage event: the session's
   remainder. Its tokens are, counter by counter, the rollup less that sum, mapped to the event's fields as a 2.x
   message's tokens are: `input`, `output` exclusive of reasoning, `reasoning`, `cache read`, and `cache write` as the
   5-minute cache write. A session whose remainder is zero in every counter has no such event, unless one is already
   stored for it, as requirement 7 says.
2. The remainder's event has the session's `session_id`, `run`, `role`, `project` and `is_sidechain`, derived as for
   the session's messages, an `agent` of null, and a `message_id` derived from the session id alone that no OpenCode
   message id can equal. It is the same on every read of the same database, in a `backfill`, and in an extra home.
3. The remainder's provider and model are those of `session_v2.model`, and when that names no model, those of the
   session's latest assistant message that names one. Both are read by the one rule, in the one place, that gives a
   2.x message its provider and model, and this unit does not change that rule. When neither names a model, the
   remainder is recorded with a null provider and model, as a message without a model is, and the
   sync reports it as unpriced where its billing is not `local`. It is priced at ingest as a message of its model is,
   under the source's `billing`.
4. The remainder's `ts` is the session's `time_created`, so that a re-read gives the same value.
5. Each sync computes every session's remainder, also where the session's `time_updated` did not move, as it does not
   for a title, and holds it against what is stored. It records a new event only where no remainder event is stored
   for the session and the remainder is not zero in every counter, and a changed event only where the remainder's
   tokens, provider or model differ from the stored event's. Where they are the same, nothing is recorded. The event is
   valued
   as every event is at ingest: priced again when its provider, model or tokens changed, and keeping its stored
   valuation otherwise.
6. The first sync after the fix records the remainder of every session already in the database, the 33 sessions above
   included, without a `backfill`.
7. A session whose messages hold more than its rollup in any counter gets no new remainder event. A remainder event
   already stored for a session whose remainder is now zero in every counter, or whose messages now hold more than its
   rollup in any counter, is changed to zero in every counter. A remainder event is never deleted.
8. Every extra home's OpenCode database is read for remainders as the client's own is, and a `session_v2` row takes
   part only when its id is text, its `time_created` is an integer from 0 to `Number.MAX_SAFE_INTEGER`, and each
   rollup counter is an integer JavaScript can represent; a row that fails is left out without ending the read. A
   `model` that is not text or not valid JSON names no model, and requirement 3's fallback applies. A home's
   remainder event is kept only when it passes the shape check every event of a home passes, with its timestamp from
   2000 to 2100 and each token count at most 1e9, and is left out otherwise, as a message's event is.
9. `doctor`'s "opencode reconciliation" check sums, per 2.x session, the messages and the remainder the source records
   for it, with the same function as the extractor, and fails for a session whose messages hold more than its rollup
   in any counter. In the 1.x part as in the 2.x part, that function counts exactly the message rows extraction turns
   into events, and counts their tokens as extraction does.
   Its detail states, besides the count of sessions that reconcile, how many sessions have a remainder and the sum of
   their remainders' tokens. On the client's database as of 2026-12-11 it passes, with 434 of 434 sessions for 2.x.
10. The events of the 1.x part, the sessions that reconcile today and the events already stored are unaffected: no
    stored event changes key, and a session whose rollup equals its messages' sum gets no new event.
11. Unit tests, which touch no real home and pass with an empty `HOME`, cover a session with a title's remainder, one
    whose remainder grows between two syncs, one with no remainder, one whose messages exceed the rollup, a stored
    remainder that falls to zero and one whose session's messages come to exceed the rollup, a session whose model
    changes between two syncs with its tokens the same, a session whose messages and rollup grow by the same tokens,
    where the sync records the new message and leaves the remainder event and its stored valuation unchanged, a session
    with no model, a converted session that gains a
    remainder under 2.x, a row of a home with a malformed rollup, one with a `time_created` that is not an integer and
    one whose `time_created` is outside 2000 to 2100, and the doctor check on each. A
    regression test builds a 2.x database whose rollup exceeds its messages as the example session's does, and fails
    without the fix: the sync records no remainder and the check fails.
12. A copy of the client's OpenCode database, not the live one, synced into a throwaway store, records for each of the
    33 sessions that exist only in 2.x events whose tokens sum to its rollup, counter by counter, and `doctor` run
    against the copy passes its "opencode reconciliation" check. The record names the copy, the machine and the
    figures.
13. The README states that OpenCode 2 adds the usage of a session's title, compaction and generation requests to the
    session's rollup and to no message, that the source records it as one event per session with the rollup less the
    messages, under the session's model and at its start, and what the check now compares.
14. A session's messages and its rollup, from which its remainder is computed, come from one state of the database, in
    the client's database and in an extra home's.

## Decisions

* **Usage supported.** The maintainer, on the client and in the extra homes, compares harnesses and models by what
  they cost. The requirements hold for OpenCode 2.4.5 databases, with or without a 1.x part, read while OpenCode runs.
  An extra home's database is untrusted input as for the other sources: a malformed row is left out, and nothing in it
  can make the read fail or read beyond the database. A home's figures are its own to forge: a home whose message row
  has the id of a remainder, or whose session has the id of another home's or the client's session, makes the
  stored event the one read last, as a home that presents the ids of an existing message's event does today. Two
  homes holding one session yield one remainder key, and the one read last is stored, as for one message in two homes.
  Neither is defended against: recorded as a limitation.
* **The remainder, not a reconstruction of each request.** The database keeps the usage of these requests only as a
  sum in the rollup. The event that publishes them is not kept: the `event` table is empty here, so reading it was
  rejected. Reading OpenCode's logs was rejected for the same reason, and because they are not the database the source
  reads. One event per session is the finest grain the data allows.
* **Record it rather than only explain it in `doctor`.** A check that accepts a rollup larger than its messages
  passes on this database, but leaves the usage unrecorded, and the remainder of the one session with a compaction is
  over 135,000 tokens. Teaching `doctor` to accept the gap was rejected: the gap is the usage the tool exists to count.
* **The session's model.** The event names no model, and neither does anything else in the database. A title request
  uses the model of OpenCode's `title` agent, which is `small_model` when the configuration sets one and is otherwise
  not established; the client's configuration sets none. A compaction uses the session's model. `session_v2.model` is
  the session's current model, so the remainder is priced at it. Where a title model, or an earlier model of a session
  that switched, differs from it, the remainder is priced at the wrong model's rate: recorded as a limitation.
* **The model is read again on every sync.** When the session's model moves, the remainder follows it and is priced
  again, as a message whose model changes is. Fixing the model at the event's first record was rejected: a `backfill`
  or a read of the same database in a fresh store would then choose another model than the stored event has, and
  requirement 2 has every read of one database give the same event. A session with no model keeps its remainder,
  unpriced, rather than losing its tokens, as a message without a model does today. The remainder reads a model by
  the rule a message's model is read by, and a stricter rule for the remainder alone was rejected: two rules for one
  field would let a session's remainder and its messages disagree on its model, and a stricter rule for messages too
  changes extraction beyond this bug. A model label from a home that is not text is left out by the home's shape
  check of requirement 8.
* **What is stored decides what is recorded.** A sync records a remainder as new or changed by comparing it with the
  stored event, not by what moved in the database, so that the first sync after the fix, a fresh store and a
  `backfill` record the same events, and a sync that computes the stored remainder again records no remainder event. Its
  valuation follows plan 004's freeze, as every event's does: where a message and the rollup grow by the same tokens,
  the message is recorded, and the remainder's tokens, provider and model are unchanged and its price stays as
  stored.
* **The session's start as `ts`.** The rollup has no time of its own, and its `time_updated` does not move when a
  title's usage is added. The session's `time_created` never changes, so a re-read does not report the event as
  changed. A compaction late in a long session is dated at its start: recorded as a limitation.
* **No remainder where the messages exceed the rollup.** That is a change of OpenCode's format or a fork's copied
  messages, not usage, and a negative count would subtract usage that was recorded. `doctor` reports it instead.
* **A stored remainder is kept current, down to zero.** A remainder shrinks when the messages grow faster than the
  rollup, and can reach zero or turn into messages that exceed the rollup without the rollup ever falling. The stored
  event then takes the remainder as it now is, zero in every counter where there is none, so that the stored usage
  of a session is what its rollup shows as last read. Keeping the event as it was last stored was rejected: it would
  count usage the database no longer shows, while `doctor` passed. Deleting it was rejected: nothing in the tool
  deletes an event, and the archive, read last-wins, and Postgres, which upserts, already carry a changed event,
  where a deletion would need a path of its own through both.
* **Reading while OpenCode writes.** A remainder computed from messages of one state of the database and a rollup of
  another could show usage, or a mismatch, that neither state has, so both come from one state. How the read achieves
  that is left to the plan. Whether
  OpenCode 2.4.5 writes a message's tokens and the matching increase of the rollup in one transaction was not
  checked. Where it does not, a read between the two sees a remainder too small, or messages that exceed the rollup,
  and the next sync corrects the stored event under requirements 5 and 7: recorded as a limitation.
* **One function for the check and the extractor.** Today the check parses messages with rules of its own: it counts a
  row whose `tokens` is any value that is not false, and a counter that is text would be joined to the sum as text.
  The extractor's rules, which decide what is recorded, are the ones the check takes, in the 1.x part too. The two
  differ only on malformed rows; requirement 12's run of `doctor` on the copy shows whether the client's 1.x part
  still reconciles.
* **No split by source.** The `source` of a request is not stored, so the remainder of a session with a title and a
  compaction is one event. A role or an agent such as `title` would claim a split the data does not have, so `agent`
  is null.
* **Recomputed for every session on each sync.** A title's usage does not move the session's `time_updated`, so a
  watermark on the session would miss it. How the recomputation is bounded is left to the plan.
* **Checklist items not changed by this unit.** The rows read for messages and their dedupe, the reading of the read
  tool's parts, retention, the read-only open, in which requirement 14 asks for one state of the database, the
  credentials in the
  database and the source's configuration entry
  stay as plan 025 and unit 0012 left them: the remainder is read from the same database, in the same read-only
  open, under the same `sources.opencode` entry and its `enabled`, path and `billing`, in the client and in every
  extra home. OpenCode deletes a session's rows with the session, and a remainder already stored stays stored, as a
  message's event does.

## Non-goals

* Splitting a remainder into title, compaction and generation requests, or giving each its own time or model.
* Recovering the cost of a request from OpenCode's `cost` figures: the event is priced from the price table, as every
  OpenCode event is.
* OpenCode 2.4.2 or another 2.x release than 2.4.5. No session of this database was created by another, and a release
  that changes how the rollup is kept is a new unit.
* The tokens of a 1.x title request, which OpenCode 1 recorded nowhere.

## Beyond the request

1. A `doctor` warning when a session's model changed during the session, so that a remainder priced at the session's
   current model can be read with care. It costs a query of the `model-switched` rows. Without it, a session that
   switched has its remainder priced at the last model with nothing saying so; one such row exists on this machine.
2. A `harness-usage` report or dashboard figure of remainders apart from message usage. It costs a field on the event
   or a query on the message id, and a panel. Without it, a remainder counts with the session's other usage and cannot
   be told from it in the dashboard.
